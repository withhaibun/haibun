/**
 * The Hono server of an instance: it listens on its ports, serves the routes, folders and `/rpc` method families mounted
 * on it, and records each mounted route as an endpoint.
 */
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { readerAt, REQUEST_CALL, runInCall, type TCallContext } from "@haibun/core/lib/domains/capability-context.js";
import { Hono } from "hono";
import { LinearRouter } from "hono/router/linear-router";
import { bodyLimit } from "hono/body-limit";
import { basicAuth } from "hono/basic-auth";
import { every } from "hono/combine";
import { serve, type ServerType } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { getConnInfo } from "@hono/node-server/conninfo";
import { existsSync, statSync, readdirSync } from "fs";
import { resolve, sep } from "path";
import { esc } from "@haibun/core/lib/domains/document-content.js";
import type { IEventLogger, IQuadStore } from "@haibun/core/lib/steps/ports.js";
import type { TClock } from "@haibun/core/lib/actuality/ports.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { ACTION_BEGIN, RPC_ROUTE } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describePortOccupant, PROBE_TIMEOUT_MS } from "@haibun/core/lib/adapters/port-occupant.js";
import { Access, ENDPOINT_CLASS } from "@haibun/core/lib/domains/resources.js";
import { COMPONENTS_PATH, isUnderComponents } from "@haibun/core/lib/domains/authority-types.js";
import type { TRpcMethod } from "@haibun/core/lib/transport/ports.js";
import {
	WEB_SERVER_PORT_OPTION,
	type TRouteTypes,
	ROUTE,
	ROUTE_TYPES,
	EndpointLabels,
	admitsHost,
	misdirected,
	bodyLimitOf,
	PRESENTED_AUTHORITY_HEADER,
	isLoopback,
} from "../domains/web-server.js";
import type { TServing } from "../pipelines/server-settings.js";
import type { Context, IWebServer, MiddlewareHandler, TRouteMap, TRoutePurpose, TRequestHandler } from "../ports.js";
import { admitOpening } from "@haibun/core/lib/domains/capability-context.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";

const EMPTY_MOUNTS = (): TRouteMap => ({ get: {}, post: {}, put: {}, delete: {}, head: {}, options: {} });

/** The root path. A folder mounted there shares its addresses with the server's other routes, and an index names its own
 *  mount point by it. */
const ROOT = "/";
/** The file a served folder serves for its own address and for each folder it holds. */
const INDEX_FILE = "index.html";
/** Payload Too Large. */
const TOO_LARGE = 413;
/** Misdirected Request: the request names a host this server doesn't serve. */
const MISDIRECTED = 421;
/** Whether a request arrived over a connection: the Node server states its incoming message, and a request this process sends to the app directly states none. */
const hasConnection = (c: Context): boolean => "incoming" in Object(c.env);

/** The remedy a refused port's message states: free the port, or state another for this server. */
const PORT_REMEDY = `. Stop the process that holds the port, or serve this server elsewhere by stating ${WEB_SERVER_PORT_OPTION}`;

export class ServerHono implements IWebServer {
	static listeningPorts: Map<number, string> = new Map();
	private servers = new Map<number, ServerType>();
	private _app!: Hono;
	private _mounted: TRouteMap = EMPTY_MOUNTS();
	/** Each route whose Endpoint record the store refused, with why, which close() states. */
	private unrecorded: string[] = [];
	/** The `/rpc` method families served, by their prefix. */
	private rpcFamilies = new Map<string, Record<string, TRpcMethod>>();
	private _port?: number;
	readonly allowedWithoutDelegation: readonly string[];
	readonly origins: readonly string[];
	readonly originalUrlSecret: string | undefined;
	/** When the server last served a request from outside, or null before it serves one. */
	#lastRequestAt: string | null = null;
	/** How many requests from outside the server is serving now, apart from a handshake, which `countRequest` moves. */
	#requestsInFlight = 0;

	constructor(
		private readonly eventLogger: IEventLogger,
		private readonly base: string,
		private readonly getStore: () => IQuadStore,
		/** The clock that dates each record the server writes. */
		private readonly clock: TClock,
		/** The origins the server is reached at, what every caller may do without a delegation, and the people every route
		 *  admits by HTTP basic auth before anything else reads a request: empty, the server admits every visitor. */
		private readonly serving: TServing,
		/** Returns the call a route of a component runs under, which the authority holds while the component's delegation lasts. */
		private readonly componentCall: (component: string) => TCallContext,
	) {
		this.allowedWithoutDelegation = serving.allowedWithoutDelegation;
		this.origins = serving.origins;
		this.originalUrlSecret = serving.originalUrlSecret;
		this.createApp();
	}

	private createApp(): void {
		this._app = new Hono({ router: new LinearRouter() });
		// On every interface, the server serves only requests addressed to a host it serves (admitsHost), so a page whose
		// name rebinds to this machine doesn't reach it as a page of its own. The request's address holds the host its Host
		// header names, since the Node server builds the address from that header. A request comes from this machine where its
		// connection's address is loopback, or where it has no connection: only code in this process sends a request without one.
		this._app.use("*", async (c, next) => {
			const host = new URL(c.req.url).host;
			const fromThisMachine = !hasConnection(c) || isLoopback(this.remoteAddressOf(c) ?? "");
			if (!admitsHost(this.origins, host, fromThisMachine)) return c.text(misdirected(this.origins, host), MISDIRECTED);
			await next();
		});
		// A body is refused past its limit as it arrives, before a gate reads it whole to check what it proves. A request that doesn't
		// present a proof is held to the smaller limit.
		this._app.use("*", (c, next) => {
			const maxSize = bodyLimitOf(c.req.header(PRESENTED_AUTHORITY_HEADER) !== undefined);
			return bodyLimit({ maxSize, onError: (refused) => refused.text(`A request's body holds at most ${maxSize} bytes, and this one holds more.`, TOO_LARGE) })(c, next);
		});
		// The server states when it last served a request from outside. A supervisor reads the handshake to read that time, so the
		// handshake isn't such a request.
		this._app.use("*", async (c, next) => {
			await next();
			if (!new URL(c.req.url).pathname.endsWith(`${RPC_ROUTE}${ACTION_BEGIN}`)) this.#lastRequestAt = recordTime({ clock: this.clock });
		});
		const [first, ...others] = this.serving.admitted;
		if (first) this._app.use("*", basicAuth(first, ...others));
	}

	get lastRequestAt(): string | null {
		return this.#lastRequestAt;
	}

	get requestsInFlight(): number {
		return this.#requestsInFlight;
	}

	/** Counts `response` among the requests in flight until its response ends, which for a live stream the server holds open is when the
	 *  stream ends. A handshake is the supervisor reading this server, not a request it serves, so it isn't counted. */
	private countRequest(request: IncomingMessage, response: ServerResponse): void {
		if (request.url === undefined || request.url.endsWith(`${RPC_ROUTE}${ACTION_BEGIN}`)) return;
		this.#requestsInFlight += 1;
		let serving = true;
		const served = () => {
			if (!serving) return;
			serving = false;
			this.#requestsInFlight -= 1;
		};
		response.once("finish", served);
		response.once("close", served);
	}

	get app(): Hono {
		return this._app;
	}
	get mounted(): TRouteMap {
		return this._mounted;
	}
	get port(): number | undefined {
		return this._port;
	}

	remoteAddressOf(c: Context): string | undefined {
		return getConnInfo(c).remote.address;
	}

	listen(why: string, port: number, hostname: string): Promise<void> {
		if (typeof port !== "number" || Number.isNaN(port) || port <= 0) {
			throw new Error(`ServerHono.listen takes a port above 0, and was given "${port}"; state the port as a whole number above 0`);
		}
		// The bind is the opening a call's caveats bound (review C2), checked before the port is taken, as listenOn checks a Node server's.
		admitOpening({ action: CAVEATED_ACTION.listen, what: `the web server for ${why}`, host: hostname, port });
		if (ServerHono.listeningPorts.has(port)) {
			return Promise.reject(new Error(`ServerHono.listen for ${why}: port ${port} (${hostname}) already in use for ${ServerHono.listeningPorts.get(port)}${PORT_REMEDY}`));
		}
		return new Promise((resolve, reject) => {
			try {
				// Each request is served as a request of its own, which holds only what its route states (REQUEST_CALL).
				const server = serve({ fetch: (req, env) => runInCall(REQUEST_CALL, async () => await this._app.fetch(req, env)), port, hostname }, () => {
					this._port = port;
					this.servers.set(port, server);
					ServerHono.listeningPorts.set(port, why);
					this.eventLogger.debug(`ServerHono listening on port ${port} (${hostname})`);
					resolve();
				});
				// A request, and its response ending, bounds the count a supervisor reads so it spares a server that is serving.
				server.on("request", (request, response) => this.countRequest(request, response));
				server.on("error", (e: Error) => {
					// A failed bind names the occupant where it can: "EADDRINUSE" alone reads as a dead server, when the
					// situation is a held port and the recourse is to stop what holds it or serve elsewhere.
					void describePortOccupant(port, PROBE_TIMEOUT_MS).then((answering) =>
						reject(new Error(`ServerHono.listen: failed on port ${port} (${hostname}): ${e.message}${answering ? `, ${answering}` : ""}${PORT_REMEDY}`)),
					);
				});
			} catch (e) {
				reject(new Error(`ServerHono.listen: failed on port ${port} (${hostname}): ${errorDetail(e)}`));
			}
		});
	}

	clearMounted(): void {
		if (this.servers.size > 0) {
			throw new Error("ServerHono.clearMounted: cannot clear while server is listening, close() first");
		}
		this.resetMounts();
	}

	/** Closes each server and ends its connections. It resolves after each server has closed and the event loop has polled
	 *  once more, so a client in this process sees its pooled connections end and doesn't send a later server's first call
	 *  on a socket the closed server ended ("other side closed"). Throws where the Endpoint of a route it served wasn't recorded. */
	async close(): Promise<void> {
		const closing = [...this.servers].map(([port, server]) => {
			this.eventLogger.debug(`ServerHono closing on port ${port}`);
			ServerHono.listeningPorts.delete(port);
			const closed = new Promise<void>((resolve) => server.close(() => resolve()));
			if ("closeAllConnections" in server) server.closeAllConnections();
			return closed;
		});
		this.servers.clear();
		this._port = undefined;
		this.resetMounts();
		await Promise.all(closing);
		await new Promise<void>((resolve) => setImmediate(resolve));
		const unrecorded = this.unrecorded.splice(0);
		if (unrecorded.length > 0) throw new Error(`the web server didn't record the Endpoint of ${unrecorded.length} routes it served: ${unrecorded.join("; ")}`);
	}

	/** What is served ends with the feature that served it: its routes and its `/rpc` method families. */
	private resetMounts(): void {
		this._mounted = EMPTY_MOUNTS();
		this.rpcFamilies.clear();
		this.createApp();
	}

	addRpcMethods(prefix: string, purpose: TRoutePurpose, methods: Record<string, TRpcMethod>): void {
		this.validatePurpose(purpose);
		if (!prefix.endsWith(".")) throw new Error(`ServerHono.addRpcMethods: a family's prefix ends in ".", not "${prefix}"`);
		if (this.rpcFamilies.has(prefix)) throw new Error(`ServerHono.addRpcMethods: the ${prefix} family is already served`);
		this.rpcFamilies.set(prefix, methods);
		this.persistEndpoint("post", `/rpc/${prefix}*`, { ...purpose, service: true });
	}

	rpcMethod(method: string): TRpcMethod | undefined {
		for (const [prefix, methods] of this.rpcFamilies) {
			const name = method.slice(prefix.length);
			if (method.startsWith(prefix) && Object.hasOwn(methods, name)) return methods[name];
		}
		return undefined;
	}

	addRoute(type: TRouteTypes, path: string, purpose: TRoutePurpose, ...handlers: TRequestHandler[]): void {
		this.validatePurpose(purpose);
		this.validateRouteType(type);
		this.validatePath(path);
		this.ensureNotMounted(type, path);
		this.eventLogger.debug(`ServerHono: adding ${type} route at ${path} (${purpose.description})`);
		this.registerRoute(type, path, handlers, purpose);
		this.mount(type, path, handlers.toString(), purpose);
	}

	/** Mounts every HTTP method at `path` and `${path}/*` after checking purpose, path validity, and mount conflicts. */
	addAll(path: string, purpose: TRoutePurpose, handler: TRequestHandler): void {
		this.validatePurpose(purpose);
		this.validatePath(path);
		this.ensureNotMounted(ROUTE.get, path);
		this.ensureNotMounted(ROUTE.post, path);
		const wildcard = path.endsWith("/") ? `${path}*` : `${path}/*`;
		this.eventLogger.debug(`ServerHono: adding all routes at ${path} (${purpose.description})`);
		const served = this.servedAs(purpose, handler);
		this._app.all(path, served);
		this._app.all(wildcard, served);
		const what = handler.toString();
		this._mounted.get[path] = what;
		this._mounted.post[path] = what;
		this.persistEndpoint(ROUTE.post, path, purpose);
	}

	/** Idempotent mount: no-op if the exact path is already mounted for the method. Use for
	 *  routes that may legitimately be registered by repeated step invocations within a feature. */
	addRouteIfAbsent(type: TRouteTypes, path: string, purpose: TRoutePurpose, ...handlers: TRequestHandler[]): void {
		if (this._mounted[type]?.[path]) return;
		this.addRoute(type, path, purpose, ...handlers);
	}

	checkAddStaticFolder(relativeFolder: string, mountAt: string, purpose: TRoutePurpose, ...before: MiddlewareHandler[]): void {
		if (!relativeFolder) throw new Error("ServerHono.checkAddStaticFolder: relativeFolder is required");
		if (!mountAt) throw new Error("ServerHono.checkAddStaticFolder: mountAt is required");
		this.addStaticFolderInternal(withinFolder(this.base, relativeFolder), mountAt, purpose, before);
	}

	addKnownStaticFolder(folder: string, mountAt: string, purpose: TRoutePurpose, ...before: MiddlewareHandler[]): void {
		if (!folder) throw new Error("ServerHono.addKnownStaticFolder: folder is required");
		if (!mountAt) throw new Error("ServerHono.addKnownStaticFolder: mountAt is required");
		this.addStaticFolderInternal(folder, mountAt, purpose, before);
	}

	checkAddIndexFolder(relativeFolder: string, mountAt: string, purpose: TRoutePurpose, ...before: MiddlewareHandler[]): void {
		if (!relativeFolder) throw new Error("ServerHono.checkAddIndexFolder: relativeFolder is required");
		if (!mountAt) throw new Error("ServerHono.checkAddIndexFolder: mountAt is required");
		this.validatePurpose(purpose);
		const folder = withinFolder(this.base, relativeFolder);
		this.ensureNotMounted("get", mountAt);
		this.validateFolderExists(folder);
		this.eventLogger.debug(`ServerHono: serving index from ${folder} at ${mountAt}`);

		const indexPath = mountAt.endsWith("/") ? `${mountAt}*` : `${mountAt}/*`;
		const relativeOf = (c: Context) => c.req.path.replace(mountAt, "").replace(/^\//, "");
		this._app.get(
			indexPath,
			forHeld(mountAt, (c) => holds(folder, relativeOf(c), undefined), before),
			async (c) => {
				const requestPath = relativeOf(c);
				const fullPath = resolve(folder, requestPath);
				if (!isWithin(folder, fullPath) || !existsSync(fullPath)) return c.notFound();
				const stat = statSync(fullPath);
				if (stat.isDirectory()) {
					const files = readdirSync(fullPath);
					return c.html(this.generateDirectoryListing(requestPath === "" ? ROOT : requestPath, files, mountAt));
				}
				let notFoundCalled = false;
				const response = await serveStatic({ root: folder })(c, () => {
					notFoundCalled = true;
					return Promise.resolve();
				});
				return notFoundCalled || !response ? c.notFound() : response;
			},
		);
		this.mount("get", mountAt, folder, purpose);
	}

	private addStaticFolderInternal(folder: string, mountAt: string, purpose: TRoutePurpose, before: MiddlewareHandler[]): void {
		this.validatePurpose(purpose);
		this.validatePath(mountAt);
		this.ensureNotMounted("get", mountAt);
		this.validateFolderExists(folder);
		this.eventLogger.debug(`ServerHono: serving static files from ${folder} at ${mountAt}`);
		const staticPath = mountAt.endsWith("/") ? `${mountAt}*` : `${mountAt}/*`;
		const relativeOf = (path: string) => path.replace(mountAt, "");
		this._app.get(
			staticPath,
			forHeld(mountAt, (c) => holds(folder, relativeOf(c.req.path), INDEX_FILE), before),
			serveStatic({ root: folder, rewriteRequestPath: relativeOf }),
		);
		this._app.get(
			mountAt,
			forHeld(mountAt, () => holds(folder, INDEX_FILE, INDEX_FILE), before),
			serveStatic({ root: folder, rewriteRequestPath: () => `/${INDEX_FILE}` }),
		);
		this.mount("get", mountAt, folder, purpose);
	}

	private validatePurpose(purpose: TRoutePurpose): void {
		if (!purpose || typeof purpose.description !== "string" || purpose.description.trim() === "") {
			throw new Error("ServerHono: route purpose.description is required (cannot mount an endpoint without a purpose)");
		}
	}

	private validateRouteType(type: TRouteTypes): void {
		if (!ROUTE_TYPES.includes(type)) throw new Error(`ServerHono doesn't serve a route of the method "${type}"; serve one of ${ROUTE_TYPES.join(", ")}`);
	}

	private validatePath(path: string): void {
		const sanitized = path.replace(/[^a-zA-Z0-9/\-:_.]/g, "").replace(/:(?![a-zA-Z0-9_-])/g, "");
		if (path !== sanitized) throw new Error(`ServerHono: path "${path}" has illegal characters`);
		if (/\.\./g.test(path)) throw new Error(`ServerHono: path "${path}" has multiple dots`);
		// A component's delegation targets a path under COMPONENTS_PATH, so a route there would register an audience scope over it.
		if (isUnderComponents(path))
			throw new Error(`ServerHono: path "${path}" is under ${COMPONENTS_PATH}, which the targets of components' delegations hold, and a route is served outside it`);
	}

	private ensureNotMounted(type: TRouteTypes, path: string): void {
		const alreadyMounted = this._mounted[type][path] || Object.keys(this._mounted[type]).find((m: string) => m.startsWith(`${path}/`));
		if (alreadyMounted) throw new Error(`ServerHono: cannot mount ${type} at "${path}" - already mounted`);
	}

	private validateFolderExists(folder: string): void {
		if (!existsSync(folder)) throw new Error(`ServerHono: folder "${folder}" doesn't exist`);
		if (!statSync(folder).isDirectory()) throw new Error(`ServerHono: "${folder}" is not a directory`);
	}

	/** Returns `handler` running as its route's purpose states: a public reader for a route that states a public read, and the component's
	 *  call for a route of a component, since a request holds only what its route states. */
	private servedAs({ reads, component }: TRoutePurpose, handler: TRequestHandler): TRequestHandler {
		const callOf = component !== undefined ? () => this.componentCall(component) : reads !== undefined ? () => readerAt(reads) : undefined;
		return callOf === undefined ? handler : (c) => runInCall(callOf(), async () => await handler(c));
	}

	/** Mounts a route's handlers, each running as its route's purpose states. */
	private registerRoute(type: TRouteTypes, path: string, handlers: TRequestHandler[], purpose: TRoutePurpose): void {
		const [first, ...more] = handlers.map((handler) => this.servedAs(purpose, handler));
		if (!first) throw new Error(`ServerHono: a ${type} route at "${path}" doesn't have a handler`);
		this._app.on(type.toUpperCase(), path, first, ...more);
	}

	/** What is served is recorded as its Endpoint, so the graph holds every route the instance serves. */
	private mount(type: TRouteTypes, path: string, what: string, purpose: TRoutePurpose): void {
		this._mounted[type][path] = what;
		this.persistEndpoint(type, path, purpose);
	}

	/** Persist the mounted route as an Endpoint vertex: the existing object that an observed HttpRequest edges toward, identified
	 *  by its `url`, at private, the one level its type declares. */
	private persistEndpoint(type: TRouteTypes, path: string, purpose: TRoutePurpose): void {
		// The mount path is synchronous, so a failed write is held, and close() states it.
		this.getStore()
			.merge({
				"@type": EndpointLabels.Endpoint,
				accessLevel: Access.private,
				url: path,
				method: type.toUpperCase(),
				description: purpose.description,
				endpointClass: purpose.service ? ENDPOINT_CLASS.service : ENDPOINT_CLASS.route,
				reads: purpose.reads,
				component: purpose.component,
				generatedAtTime: recordTime({ clock: this.clock }),
			})
			.catch((e: unknown) => this.unrecorded.push(`${type} ${path}: ${errorDetail(e)}`));
	}

	private generateDirectoryListing(dirPath: string, files: string[], mountAt: string): string {
		const items = files
			.map((file) => {
				const href = `${mountAt}/${dirPath}/${file}`.replace(/\/+/g, "/");
				return `<li><a href="${esc(href)}">${esc(file)}</a></li>`;
			})
			.join("\n");
		return `<!DOCTYPE html><html><head><title>Index of ${esc(dirPath)}</title></head><body><h1>Index of ${esc(dirPath)}</h1><ul>${items}</ul></body></html>`;
	}
}

/** Whether `path` is `folder` or under it. */
const isWithin = (folder: string, path: string): boolean => path === resolve(folder) || path.startsWith(`${resolve(folder)}${sep}`);

/** Whether `folder` holds what `relative` names: a file, or a folder, which holds `index` where one is named. */
function holds(folder: string, relative: string, index: string | undefined): boolean {
	const target = resolve(folder, `./${relative}`);
	if (!isWithin(folder, target) || !existsSync(target)) return false;
	return index === undefined || !statSync(target).isDirectory() || existsSync(resolve(target, index));
}

/** `gates` in turn, for each request a folder mounted at `mountAt` serves. A folder mounted elsewhere than the root serves
 *  every address under its mount, held or not, so a gate refuses a caller before the folder shows what it holds. A folder
 *  mounted at the root shares its addresses with the server's other routes, so its gates take only a request for a file
 *  that `held` states it holds, and another request passes them by to the routes after the folder's. */
const forHeld = (mountAt: string, held: (c: Context) => boolean, gates: MiddlewareHandler[]): MiddlewareHandler => {
	const gated = every(...gates);
	return (c, next) => (mountAt !== ROOT || held(c) ? gated(c, next) : next());
};

/** The folder `relative` names under `base`, refused where it leads out of `base`: a feature serves what its base holds. */
export function withinFolder(base: string, relative: string): string {
	const folder = resolve(base, relative);
	if (!isWithin(base, folder)) throw new Error(`ServerHono: ${relative} leads out of ${base}, and a served folder is one the base holds`);
	return folder;
}
