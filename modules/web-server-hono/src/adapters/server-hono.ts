/**
 * The Hono server of an instance: it listens on its ports, serves the routes, folders and `/rpc` method families mounted
 * on it, and records each mounted route as an endpoint.
 */
import { runEngineWrite } from "@haibun/core/lib/records/domains/engine-writes.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { callBounds, readerAt, REQUEST_CALL, requestCallIn, runInCall, turnBound, type TCallContext } from "@haibun/core/lib/domains/capability-context.js";
import { outsideReceiver, turnRefusal } from "@haibun/core/lib/conversation/domains/egress-ceiling.js";
import { POLICY_HEADER, REFERRER_POLICY, reachPolicy } from "@haibun/core/lib/domains/page-reach.js";
import { isSafeMethod } from "@haibun/core/lib/domains/http-method.js";
import { callRefused, REFUSED_INVOCATION } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { TURN_HEADER, turnOfHeader, unboundRoute } from "@haibun/core/lib/transport/domains/turn-header.js";
import { Hono } from "hono";
import { LinearRouter } from "hono/router/linear-router";
import { bodyLimit } from "hono/body-limit";
import { basicAuth } from "hono/basic-auth";
import { compress } from "hono/compress";
import { every, except } from "hono/combine";
import { serve, type HttpBindings, type ServerType } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { getConnInfo } from "@hono/node-server/conninfo";
import { existsSync, statSync } from "fs";
import type { IEventLogger, IQuadStore } from "@haibun/core/lib/steps/ports.js";
import type { TClock } from "@haibun/core/lib/actuality/ports.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { ACTION_BEGIN, RPC_ROUTE } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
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
	PRESENTED_AUTHORITY_HEADER,
	HEADERS_TOO_LARGE_SAID,
	REQUEST_BODY_LIMIT_BYTES,
	REQUEST_HEADERS_LIMIT_BYTES,
	unreadRequest,
	UNPROVED_BODY_LIMIT_BYTES,
	ROUTE_READS,
	isLoopback,
	HEALTH_ROUTE,
} from "../domains/web-server.js";
import type { TServing } from "../pipelines/server-settings.js";
import type { Context, IWebServer, MiddlewareHandler, TRouteCalls, TRouteMap, TRoutePurpose, TRequestHandler, TFindsWithin, TKeeps, TSharedCaches } from "../ports.js";
import { admitOpening } from "@haibun/core/lib/domains/capability-context.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";

/** The refusal for a route whose purpose has no description, since an endpoint can't be mounted without a purpose. */
export const PURPOSE_DESCRIPTION_REQUIRED = "ServerHono: route purpose.description is required (cannot mount an endpoint without a purpose)";
/** The refusal for a route whose path a route of the same method already occupies, or for a mount that serves every path below its own where such a route sits below it. */
export const routeAlreadyMountedRefusal = (type: string, path: string): string => `ServerHono: a ${type} route is already mounted at "${path}" or below it`;
/** The refusal for a route path with characters a route path can't hold. */
export const illegalPathCharactersRefusal = (path: string): string => `ServerHono: path "${path}" has illegal characters`;
/** The refusal for a route path that climbs out of its folder with "..". */
export const dotDotPathRefusal = (path: string): string => `ServerHono: path "${path}" contains "..", which a route's path can't include`;
/** The refusal for a route under the components' targets, which a component's delegation registers an audience scope over. */
export const reservedPathRefusal = (path: string): string =>
	`ServerHono: a route can't be added at "${path}" because paths under ${COMPONENTS_PATH} are reserved for the targets of components' delegations`;
/** The refusal for a family of RPC methods whose prefix doesn't end in a dot. */
export const rpcPrefixRefusal = (prefix: string): string => `ServerHono.addRpcMethods: the prefix of a family of RPC methods must end in ".", and "${prefix}" doesn't`;
/** The refusal for a family of RPC methods registered under a prefix already in use. */
export const rpcFamilyRegisteredRefusal = (prefix: string): string => `ServerHono.addRpcMethods: RPC methods are already registered under the prefix ${prefix}`;
/** The refusal for a listen port that isn't a whole number above 0. */
export const portNotWholeRefusal = (port: number): string => `ServerHono.listen needs a port that is a whole number above 0, and was given "${port}"`;
/** The refusal for a folder added without the path it mounts at. */
export const MOUNT_AT_REQUIRED = "ServerHono: a folder is served at a path. State mountAt";

/** The refusal for routes whose Endpoint the web server couldn't record, naming how many and which. */
export const unrecordedRoutesRefusal = (count: number, routes: string): string => `the web server couldn't record an Endpoint for ${count} of the routes it served: ${routes}`;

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

/** Resolves once the response to a request has been sent or its connection has closed, or at once where this process sent the request to the app directly. */
const responseSent = (c: Context): Promise<void> =>
	hasConnection(c)
		? new Promise((resolve) => {
				const { outgoing }: HttpBindings = c.env;
				for (const ended of ["finish", "close"]) outgoing.once(ended, () => resolve());
			})
		: Promise.resolve();

/** Whether a request at `path` is a supervisor's reading of this server, and not a request the server serves for someone. */
const supervises = (path: string): boolean => path.endsWith(`${RPC_ROUTE}${ACTION_BEGIN}`) || path === HEALTH_ROUTE;

/** The remedy a refused port's message states: free the port, or state another for this server. */
const PORT_REMEDY = `. Stop the process that is using the port, or set ${WEB_SERVER_PORT_OPTION} to another port`;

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
	readonly origins: readonly string[];
	readonly originalUrlSecret: string | undefined;
	/** When the server last served a request from outside, or null before it serves one. */
	#lastRequestAt: string | null = null;
	/** How many requests from outside the server is serving now, apart from a handshake, which `countRequest` moves. */
	#requestsInFlight = 0;

	constructor(
		private readonly eventLogger: IEventLogger,
		private readonly getStore: () => IQuadStore,
		/** The clock that dates each record the server writes. */
		private readonly clock: TClock,
		/** The origins the server is reached at, what every caller may do without a delegation, and the people every route
		 *  admits by HTTP basic auth before anything else reads a request: empty, the server admits every visitor. */
		private readonly serving: TServing,
		/** The call of a route of a component, and of a route that serves its reader's own reads. */
		private readonly calls: TRouteCalls,
		private readonly within: TFindsWithin,
		private readonly caches: TSharedCaches,
	) {
		this.origins = serving.origins;
		this.originalUrlSecret = serving.originalUrlSecret;
		this.createApp();
	}

	get allowedWithoutDelegation(): readonly string[] {
		return this.serving.allowedWithoutDelegation;
	}

	get withdrawn(): AbortSignal {
		return this.serving.withdrawn;
	}

	private createApp(): void {
		this._app = new Hono({ router: new LinearRouter() });
		// Every response states what a document of this server may reach, beside the policy its route states, so a page that states none is held too. A
		// browser also resolves the hosts a page links to, before a reader follows one, unless the response states otherwise.
		const reach = reachPolicy(this.serving.pageOrigins);
		this._app.use("*", async (c, next) => {
			await next();
			c.header(POLICY_HEADER, reach, { append: true });
			c.header("Referrer-Policy", REFERRER_POLICY);
			c.header("X-DNS-Prefetch-Control", "off");
		});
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
		// A body is refused past its limit as it arrives, before a gate reads it whole to check the digest its proof covers. A request that
		// presents a proof and states a body past the smaller limit is read once the proof in its headers verifies; every other request, one
		// that doesn't state its body's length among them, is held to the smaller limit.
		this._app.use("*", async (c, next) => {
			const stated = Number(c.req.header("content-length") ?? 0);
			const provesALargeBody = c.req.header(PRESENTED_AUTHORITY_HEADER) !== undefined && stated > UNPROVED_BODY_LIMIT_BYTES;
			const refusal = provesALargeBody && stated <= REQUEST_BODY_LIMIT_BYTES ? await this.calls.largeBody(c) : undefined;
			if (refusal !== undefined) return refusal;
			const maxSize = provesALargeBody ? REQUEST_BODY_LIMIT_BYTES : UNPROVED_BODY_LIMIT_BYTES;
			return await bodyLimit({ maxSize, onError: (refused) => refused.text(`A request's body holds at most ${maxSize} bytes, and this one holds more.`, TOO_LARGE) })(c, next);
		});
		// The JSON reply to a call is compressed where its caller accepts it: a list of steps is a tenth of its size so. A stream of events isn't, since each event is sent as it
		// is made, and a document that a shared cache keeps isn't either, since the cache compresses it. A page of another site can't measure a reply that holds both its text and a secret,
		// since it can't make a caller's proof.
		const compressed = compress({ contentTypeFilter: (type) => type.startsWith(MEDIA_TYPE.json) });
		this._app.use("*", (c, next) => (c.req.method === "POST" ? compressed(c, next) : next()));
		// The server states when it last served a request from outside. A supervisor reads the handshake to read that time and the health address to read
		// whether the server serves, so neither is such a request.
		this._app.use("*", async (c, next) => {
			await next();
			if (!supervises(c.req.path)) this.#lastRequestAt = recordTime({ clock: this.clock });
		});
		const [first, ...others] = this.serving.admitted;
		if (first) this._app.use("*", except(HEALTH_ROUTE, basicAuth(first, ...others)));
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
		if (request.url === undefined || supervises(request.url)) return;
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

	/** Responds to a request the HTTP parser refused, which reaches no route, and logs it. Node responds without a body or a log where a server doesn't
	 *  handle this event, so a person sees a page that states a number alone. A connection that ended receives no response. */
	private refuseUnread(error: NodeJS.ErrnoException, socket: Duplex): void {
		if (error.code === "ECONNRESET" || !socket.writable) return void socket.destroy();
		const { status, said } = unreadRequest(error.code);
		if (said === HEADERS_TOO_LARGE_SAID) this.eventLogger.warn(said);
		else this.eventLogger.debug(`${said} (${error.message})`);
		socket.end(`HTTP/1.1 ${status}\r\nContent-Type: ${MEDIA_TYPE.plain}; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(said)}\r\nConnection: close\r\n\r\n${said}`);
	}

	get hasSharedCaches(): boolean {
		return this.caches.named;
	}

	keeping(c: Context, respond: (keeps: TKeeps) => Promise<Response>): Promise<Response> {
		return this.caches.serving(c, responseSent, respond);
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
			throw new Error(portNotWholeRefusal(port));
		}
		// The bind is the opening a call's caveats bound (review C2), checked before the port is taken, as listenOn checks a Node server's.
		admitOpening({ action: CAVEATED_ACTION.listen, what: `the web server for ${why}`, host: hostname, port });
		if (ServerHono.listeningPorts.has(port)) {
			return Promise.reject(new Error(`ServerHono.listen for ${why}: port ${port} (${hostname}) already in use for ${ServerHono.listeningPorts.get(port)}${PORT_REMEDY}`));
		}
		return new Promise((resolve, reject) => {
			try {
				const server = serve({ fetch: (req, env) => this.requested(req, env), port, hostname, serverOptions: { maxHeaderSize: REQUEST_HEADERS_LIMIT_BYTES } }, () => {
					this._port = port;
					this.servers.set(port, server);
					ServerHono.listeningPorts.set(port, why);
					this.eventLogger.debug(`ServerHono listening on port ${port} (${hostname})`);
					resolve();
				});
				// A request, and its response ending, bounds the count a supervisor reads so it spares a server that is serving.
				server.on("request", (request, response) => this.countRequest(request, response));
				server.on("clientError", (error: NodeJS.ErrnoException, socket) => runInCall(REQUEST_CALL, () => this.refuseUnread(error, socket)));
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

	/** Serves a request as one of its own, which holds only what its route states (REQUEST_CALL), within the model's turn its header states. */
	private async requested(request: Request, env: unknown): Promise<Response> {
		let turn: ReturnType<typeof turnOfHeader>;
		try {
			turn = turnOfHeader(request.headers.get(TURN_HEADER));
		} catch (err) {
			return new Response(`the request's ${TURN_HEADER} header doesn't state what a turn opened at: ${errorDetail(err)}`, { status: 400 });
		}
		return await runInCall(turn === undefined ? REQUEST_CALL : requestCallIn(turn), async () => await this._app.fetch(request, env));
	}

	clearMounted(): void {
		if (this.servers.size > 0) {
			throw new Error("ServerHono.clearMounted: the routes can't be cleared while the server is listening. Call close() first.");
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
		if (unrecorded.length > 0) throw new Error(unrecordedRoutesRefusal(unrecorded.length, unrecorded.join("; ")));
	}

	/** What is served ends with the feature that served it: its routes and its `/rpc` method families. */
	private resetMounts(): void {
		this._mounted = EMPTY_MOUNTS();
		this.rpcFamilies.clear();
		this.createApp();
	}

	addRpcMethods(prefix: string, purpose: TRoutePurpose, methods: Record<string, TRpcMethod>): void {
		this.validatePurpose(purpose);
		if (!prefix.endsWith(".")) throw new Error(rpcPrefixRefusal(prefix));
		if (this.rpcFamilies.has(prefix)) throw new Error(rpcFamilyRegisteredRefusal(prefix));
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

	addRoute(type: TRouteTypes, path: string, purpose: TRoutePurpose, handler: TRequestHandler): void {
		this.validatePurpose(purpose);
		this.validateRouteType(type);
		this.validatePath(path);
		this.ensureNotMounted(type, path);
		this.eventLogger.debug(`ServerHono: adding ${type} route at ${path} (${purpose.description})`);
		this._app.on(type.toUpperCase(), path, this.servedAs(purpose, handler));
		this.mount(type, path, handler.toString(), purpose);
	}

	/** Mounts every HTTP method at `path` and `${path}/*` after checking purpose, path validity, and mount conflicts. */
	addAll(path: string, purpose: TRoutePurpose, handler: TRequestHandler): void {
		this.validatePurpose(purpose);
		this.validatePath(path);
		this.ensureNothingBelow(ROUTE.get, path);
		this.ensureNothingBelow(ROUTE.post, path);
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
	addRouteIfAbsent(type: TRouteTypes, path: string, purpose: TRoutePurpose, handler: TRequestHandler): void {
		if (this._mounted[type][path]) return;
		this.addRoute(type, path, purpose, handler);
	}

	addFolder(folder: string, mountAt: string, purpose: TRoutePurpose, ...before: MiddlewareHandler[]): void {
		if (!mountAt) throw new Error(MOUNT_AT_REQUIRED);
		this.validatePurpose(purpose);
		this.validatePath(mountAt);
		this.ensureNothingBelow("get", mountAt);
		this.validateFolderExists(folder);
		const entry = this.within(folder);
		this.eventLogger.debug(`ServerHono: serving static files from ${folder} at ${mountAt}`);
		// A folder mounted at the root shares its addresses with the server's other routes, so a request for a file it doesn't hold passes its gates by to the routes after it.
		// A folder mounted elsewhere serves every address under its mount, held or not, so a gate refuses a caller before the folder shows what it holds.
		const serving: MiddlewareHandler = (c, next) => {
			const held = () => servedFile(entry, c.req.path.slice(mountAt.length).replace(/^\/+/, ""));
			if (mountAt === ROOT && held() === undefined) return next();
			// A gate waits while it judges a request, so the file is found once the gates have passed it.
			const sent: MiddlewareHandler = (passed, after) => {
				const file = held();
				return file === undefined ? after() : serveStatic({ path: file })(passed, after);
			};
			return every(...before, sent)(c, next);
		};
		this._app.get(mountAt.endsWith("/") ? `${mountAt}*` : `${mountAt}/*`, serving);
		this._app.get(mountAt, serving);
		this.mount("get", mountAt, folder, purpose);
	}

	private validatePurpose(purpose: TRoutePurpose): void {
		if (purpose.description.trim() === "") {
			throw new Error(PURPOSE_DESCRIPTION_REQUIRED);
		}
	}

	private validateRouteType(type: TRouteTypes): void {
		if (!ROUTE_TYPES.includes(type)) throw new Error(`ServerHono can't add a route with the method "${type}". Use one of ${ROUTE_TYPES.join(", ")}.`);
	}

	private validatePath(path: string): void {
		// A route may end in a wildcard segment, which matches every path below it.
		const stated = path.replace(/\/\*$/, "/");
		const sanitized = stated.replace(/[^a-zA-Z0-9/\-:_.]/g, "").replace(/:(?![a-zA-Z0-9_-])/g, "");
		if (stated !== sanitized) throw new Error(illegalPathCharactersRefusal(path));
		if (/\.\./g.test(path)) throw new Error(dotDotPathRefusal(path));
		// A component's delegation targets a path under COMPONENTS_PATH, so a route there would register an audience scope over it.
		if (isUnderComponents(path)) throw new Error(reservedPathRefusal(path));
	}

	/** Refuses a mount at `path` where a route of the same method is mounted there already. */
	private ensureNotMounted(type: TRouteTypes, path: string): void {
		if (this._mounted[type][path] !== undefined) throw new Error(routeAlreadyMountedRefusal(type, path));
	}

	/** Refuses a mount that serves `path` and every path below it, as a folder does, where a route of the same method is mounted at one of them already. */
	private ensureNothingBelow(type: TRouteTypes, path: string): void {
		this.ensureNotMounted(type, path);
		if (Object.keys(this._mounted[type]).some((mounted) => mounted.startsWith(`${path}/`))) throw new Error(routeAlreadyMountedRefusal(type, path));
	}

	private validateFolderExists(folder: string): void {
		if (!existsSync(folder)) throw new Error(`ServerHono: folder "${folder}" doesn't exist`);
		if (!statSync(folder).isDirectory()) throw new Error(`ServerHono: "${folder}" is not a directory`);
	}

	/** Returns the call a route's handler runs in, as its purpose states, or undefined for a route that states none, whose handler runs in
	 *  the request's own call, which holds nothing. */
	private callOf({ reads, component }: TRoutePurpose): ((c: Context) => TCallContext | Promise<TCallContext | Response>) | undefined {
		if (component !== undefined) return () => this.calls.component(component);
		if (reads === ROUTE_READS.proved || reads === ROUTE_READS.called) return (c) => this.calls[reads](c);
		return reads === undefined ? undefined : () => readerAt(reads);
	}

	/** Returns `handler` running in the call its route's purpose states, or the response that refuses the request's proof. A request that acts, of a turn that
	 *  reads above unrestricted, is refused by a route whose handler doesn't run in the turn. */
	private servedAs(purpose: TRoutePurpose, handler: TRequestHandler): TRequestHandler {
		const callOf = this.callOf(purpose);
		return async (c) => {
			const turn = turnBound();
			const { method, path } = c.req;
			const refusal = turn === undefined || purpose.holdsTurn === true || isSafeMethod(method) ? undefined : turnRefusal(outsideReceiver(unboundRoute(method, path)), turn);
			if (refusal !== undefined) return c.json(callRefused(`${method} ${path}`, refusal.refused, refusal.remedy), REFUSED_INVOCATION);
			if (callOf === undefined) return await handler(c);
			const call = await callOf(c);
			return call instanceof Response ? call : await runInCall({ ...call, ...callBounds() }, async () => await handler(c));
		};
	}

	/** What is served is recorded as its Endpoint, so the graph holds every route the instance serves. */
	private mount(type: TRouteTypes, path: string, what: string, purpose: TRoutePurpose): void {
		this._mounted[type][path] = what;
		this.persistEndpoint(type, path, purpose);
	}

	/** Persist the mounted route as an Endpoint vertex: the existing object that an observed HttpRequest edges toward, identified
	 *  by its `url`, at confidential, the one level its type declares. */
	private persistEndpoint(type: TRouteTypes, path: string, purpose: TRoutePurpose): void {
		// The mount path is synchronous, so a failed write is held, and close() states it.
		runEngineWrite(() =>
			this.getStore().merge({
				"@type": EndpointLabels.Endpoint,
				accessLevel: Access.confidential,
				url: path,
				method: type.toUpperCase(),
				description: purpose.description,
				endpointClass: purpose.service ? ENDPOINT_CLASS.service : ENDPOINT_CLASS.route,
				reads: purpose.reads === ROUTE_READS.called ? ROUTE_READS.proved : purpose.reads,
				component: purpose.component,
				generatedAtTime: recordTime({ clock: this.clock }),
			}),
		).catch((e: unknown) => this.unrecorded.push(`${type} ${path}: ${errorDetail(e)}`));
	}
}

/** Returns the file a request for `name` receives of a folder whose entries `entry` finds: the file, or the index of the folder it names, or undefined where the folder has none. */
function servedFile(entry: ReturnType<TFindsWithin>, name: string): string | undefined {
	const at = entry(name === "" ? INDEX_FILE : name);
	if (at === undefined || !existsSync(at)) return undefined;
	return statSync(at).isDirectory() ? servedFile(entry, `${name}/${INDEX_FILE}`) : at;
}
