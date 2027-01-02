import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import { MODIFIER_USE, withModifiers } from "@haibun/core/lib/domains/modifiers.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { actionNotOK, intOrError, boolOrError, errorDetail } from "@haibun/core/lib/domains/util.js";
import { AStepper, CycleWhen, type IHasCycles, type IHasOptions, type TEndActuality, type TEndFeature, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import type { StepRegistry } from "@haibun/core/lib/step-registry.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import { recordsAt } from "@haibun/core/lib/domains/resources.js";
import { DOMAIN_TEXT, DOMAIN_FILE_TREE, DOMAIN_ROUTE, DOMAIN_LINK } from "@haibun/core/lib/domains/domains.js";
import { READ_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { ServedWrites } from "@haibun/core/lib/pipelines/served-writes.js";
import { STORE_METHOD_PREFIX, storeMethods } from "@haibun/core/lib/domains/store-protocol.js";
import { basicAuthPasswords, basicAuthUsers } from "@haibun/core/lib/domains/basic-auth.js";
import { servesFrom } from "@haibun/core/lib/steps/domains/serves-from.js";
import { wholeValue } from "@haibun/core/lib/steps/domains/secrets.js";
import type { IWebServer, MiddlewareHandler, TRoutePurpose } from "./ports.js";
import { TRANSPORT, type ITransport } from "./domains/transport.js";
import {
	DEFAULT_PORT,
	DOMAIN_VISITORS_READ,
	endpointDomainDefinition,
	VISITORS_CAN_READ,
	VISITORS_READ,
	visitorsReadDomainDefinition,
	HEALTH_ROUTE,
	ROUTE,
	originsParsed,
	ORIGINS_HOLD,
	CACHES_HOLD,
	statedCaches,
	PAGE_ORIGINS_HOLD,
	servedOrigins,
	WEB_SERVER_CAPABILITIES,
	WEB_SERVER_STEPPER,
} from "./domains/web-server.js";
import { VisitorAccess, type TVisitorAccess } from "./machines/visitor-access.js";
import { FOLLOWER_WRITES_IN_FLIGHT } from "./machines/follower.js";
import { capabilityVerifier, largeBodyRefusal } from "./pipelines/capability-verifier.js";
import { SSETransport } from "./pipelines/event-stream.js";
import { Health, SERVES_NOT_SAID, SERVES_SAID } from "./pipelines/health.js";
import { calledRead, provedRead } from "./pipelines/proved-read.js";
import { serveRpc } from "./pipelines/serve-rpc.js";
import { servedFolderGates } from "./pipelines/served-folder.js";
import { serverSettings, type TServing } from "./pipelines/server-settings.js";
import { CACHED, CACHE_FIELD } from "./domains/cache-fields.js";
import { SharedCaches } from "./pipelines/shared-caches.js";
import { heldServer, holdServer, listeningPorts, sendsDrop, newServer, stopProcess, asksToSignIn } from "./root.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { admitOpening } from "@haibun/core/lib/domains/capability-context.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";

const cycles = (wss: WebServerStepper): IStepperCycles => ({
	getConcerns: () => ({
		domains: [endpointDomainDefinition, visitorsReadDomainDefinition],
		phrases: {
			stopInstance: "stop this instance because",
			asksToSignIn: "every visitor is prompted to sign in",
			isListening: "webserver is listening for",
			serveFilesAt: "serve files at",
			visitorsCanRead: VISITORS_CAN_READ,
		},
	}),
	async startFeature() {
		const { runtime } = wss.getWorld();
		// The start of the shared caches drops what they kept while an earlier feature was open to visitors.
		wss.visitors.set(VISITORS_READ.none);
		if (wss.webserver === undefined) wss.webserver = wss.newServer();
		else wss.webserver.clearMounted();
		const webserver = wss.webserver;
		// The delegated store surface: a sibling instance keeping its records in this instance's store. It is reached only
		// where the server serves RPC, since only the RPC transport calls a family's methods.
		webserver.addRpcMethods(
			STORE_METHOD_PREFIX,
			{ description: "Store methods for another instance that is delegated to keep its records in this instance's store" },
			storeMethods(() => wss.getWorld().shared.getStore(), wss.servedWrites.run),
		);
		webserver.addRoute(ROUTE.get, HEALTH_ROUTE, { description: "Whether this instance can serve, for a supervisor and a proxy", service: true }, async (c) =>
			(await wss.health.serves()) ? c.text(SERVES_SAID, 200, UNKEPT) : c.text(SERVES_NOT_SAID, 503, UNKEPT),
		);
		holdServer(runtime, webserver);
		const transport = wss.eventStream(webserver);
		runtime[TRANSPORT] = transport;
		if (wss.rpc) wss.stepRegistry = wss.serveRpc(webserver, transport);
		await wss.caches.start();
	},
	// A step ends once the caches confirm that they dropped what it changed, so what a reader is served afterwards states the change.
	async afterStep() {
		const unconfirmed = await wss.caches.confirmed();
		return unconfirmed === undefined ? undefined : { failed: unconfirmed };
	},
	// A server that lasts the whole of actuality closes as it ends, unless actuality stays.
	async endActuality({ stays }: TEndActuality) {
		if (stays) return;
		await Promise.all(wss.actualityServers.map((server) => server.close()));
		wss.actualityServers = [];
	},
	async endFeature() {
		await wss.servedWrites.end();
	},
	async featureEnded({ shouldClose }: TEndFeature) {
		if (!shouldClose) return;
		for (const s of wss.steppers) if ("detach" in s && typeof s.detach === "function") s.detach();
		wss.stepRegistry = undefined;
		wss.caches.stop();
		await wss.webserver?.close();
		wss.webserver = undefined;
	},
});

class WebServerStepper extends AStepper implements IHasOptions, IHasCycles {
	description = "Serve static files and host web content";
	/** Each feature's server is made before another stepper starts its feature, so a stepper serves on it as its feature starts. It closes after the feature's pages, which
	 *  read from it, and before what its calls read. */
	cyclesWhen = { startFeature: CycleWhen.FIRST - 2, featureEnded: CycleWhen.FIRST };

	webserver: IWebServer | undefined;
	readonly servedWrites = new ServedWrites(() => this.getWorld());
	steppers: AStepper[] = [];
	readonly health = new Health(() => this.steppers.filter(servesFrom), { now: () => this.getWorld().clock.now(), after: (...wait) => this.getWorld().clock.after(...wait) });
	stepRegistry: StepRegistry | undefined;
	cycles: IStepperCycles = cycles(this);

	options = {
		PORT: {
			base: OPTION_CATEGORY.hosts,
			desc: "The port the web server listens on",
			default: String(DEFAULT_PORT),
			port: { unset: DEFAULT_PORT },
			parse: (port: string) => intOrError(port),
		},
		INTERFACE: {
			base: OPTION_CATEGORY.hosts,
			desc: "The interface the web server listens on, such as 0.0.0.0 for every interface",
			default: LOOPBACK_INTERFACE,
			parse: (input: string) => ({ result: input }),
		},
		ORIGINS: {
			base: OPTION_CATEGORY.hosts,
			desc: "Each address the server is reached at, with its scheme, separated by commas, such as https://example.org. The server only serves requests addressed to one of these hosts, and in development also to a loopback name. A proxy's forwarded host is accepted only when it is one of these hosts, and /mcp allows cross-origin calls only from pages served at one of them. Required in production (NODE_ENV=production)",
			parse: originsParsed("ORIGINS", ORIGINS_HOLD),
		},
		PAGE_ORIGINS: {
			base: OPTION_CATEGORY.hosts,
			desc: "The other origins a page of this server may read from, with their schemes, separated by commas, such as https://tiles.example.org for the tiles of a map. A page reads images, fonts, media, frames and data from them, and doesn't run a script from them. When unset, a page reaches only this server",
			parse: originsParsed("PAGE_ORIGINS", PAGE_ORIGINS_HOLD),
		},
		CACHES: {
			base: OPTION_CATEGORY.hosts,
			desc: "The address at which each shared cache in front of this server, such as Varnish, takes drops, separated by commas, such as http://cache:8081. The server then states that these caches may keep what every reader may read, and drops what a change made out of date. When unset, a shared cache asks the server before each use of what it holds",
			parse: originsParsed("CACHES", CACHES_HOLD),
		},
		RPC: {
			base: OPTION_CATEGORY.run,
			desc: "Whether each feature's server serves RPC calls to actuality's steps from the feature's start: true or false. When true, each file served from a folder is sent with the artifact policy, so a page among those files can't run a script. When unset, the server doesn't serve RPC",
			parse: (input: string) => boolOrError(input),
		},
		BASIC_AUTH: {
			base: OPTION_CATEGORY.hosts,
			desc: "Require HTTP basic auth on every route, as a proxy's basic auth does: user:password entries, comma-separated. A request without a valid sign-in is refused with 401 before any other handling. When unset, the server admits every visitor",
			parse: (input: string) => {
				try {
					basicAuthUsers(input);
					return { result: input };
				} catch (e) {
					return { parseError: `BASIC_AUTH: ${errorDetail(e)}` };
				}
			},
			secrets: basicAuthPasswords,
		},
		ORIGINAL_URL_SECRET: {
			base: OPTION_CATEGORY.hosts,
			desc: "The secret shared with a trusted proxy that changes a request's address. The proxy sends the address its caller actually used, with an HMAC of that address made with this secret, and the server verifies a presented proof against that address instead of the one it received. When unset, a proof is verified against the address the server received",
			parse: (input: string) => ({ result: input }),
			secrets: wholeValue,
		},
	};
	port: number = DEFAULT_PORT;
	hostname: string = LOOPBACK_INTERFACE;
	/** What a visitor without an identity may do on each server of this instance. */
	visitors: TVisitorAccess = new VisitorAccess();
	/** The origins each feature's server is reached at, what every caller may do without a delegation, and whom every route admits by HTTP basic auth. */
	serving: TServing = this.servingBy({ origins: [], pageOrigins: [], admitted: [], originalUrlSecret: undefined });
	/** What decides which responses a shared cache may keep. */
	caches!: SharedCaches;
	/** Whether each feature's server serves RPC calls to actuality's steps. */
	rpc = false;

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
		const settings = serverSettings(this, world);
		this.port = settings.port;
		this.hostname = settings.hostname;
		this.serving = this.servingBy(settings.serving);
		this.rpc = settings.rpc;
		// A record's address is under the first origin the server is reached at, whichever of its origins a reader reaches it at.
		const servedAt = servedOrigins(world.moduleOptions);
		world.runtime.servedAt = servedAt;
		this.caches = new SharedCaches(statedCaches(world.moduleOptions), sendsDrop, world.clock, world.eventLogger, servedAt[0]);
		world.runtime.records = recordsAt(servedAt[0]);
		// Each feature's server serves RPC calls to actuality's steps where the option states it.
		this.servesStepCalls = settings.rpc;
	}

	steps = declareSteps({
		stopInstance: {
			gwta: withModifiers("stop this instance", { because: MODIFIER_USE.required }),
			capability: WEB_SERVER_CAPABILITIES.stop,
			description: "Ends this instance's process and logs the reason given, so the log shows what stopped it.",
			// Stopping the process doesn't write a store record; the log statement reaches the event hub, not the store.
			contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
			action: ({ reason }) => {
				this.getWorld().eventLogger.info(`stopping this instance: ${reason}`);
				stopProcess();
				return OK;
			},
		},
		asksToSignIn: {
			gwta: `every visitor to {address: ${DOMAIN_LINK}} is asked to sign in`,
			description:
				"Checks that an address refuses a request that doesn't sign in, as a site behind basic auth does. When it fails, the message gives what the address returned and what to change.",
			// The check sends a request to the address its call states, so a caller that may only read isn't allowed it.
			refutedByRead: true,
			contract: { actionType: OUTSIDE_ACTION.check, changes: [] },
			action: ({ address }) => asksToSignIn(address),
		},
		isListening: {
			gwta: `webserver is listening for {why: ${DOMAIN_TEXT}}`,
			description:
				"Starts the feature's web server listening on its port. Passes without starting it again when the server is already listening on that port. The step records the reason given, and another server that finds the port in use reports that reason.",
			// Listening is the server's in-memory state; the step doesn't write a store record.
			contract: { actionType: OUTSIDE_ACTION.activate, changes: [] },
			action: async ({ why }) => {
				await this.listen(why);
				return OK;
			},
		},
		visitorsCanRead: {
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: `${VISITORS_CAN_READ} {reads: ${DOMAIN_VISITORS_READ}}`,
			capability: EVERY_ACTION,
			description: `States what a visitor without an identity can read on this site: \`${VISITORS_READ.none}\` or \`${VISITORS_READ.unrestricted}\`. Each feature starts with \`${VISITORS_READ.none}\`, so a site that is open to visitors states it in the feature it starts with. With \`${VISITORS_READ.unrestricted}\`, a visitor reads the unrestricted records and the files the site serves, and can do nothing else. Setting it back to \`${VISITORS_READ.none}\` also ends the event streams that visitors have open and drops what shared caches keep.`,
			// What visitors read is the server's in-memory state, and the step's own record states who set it.
			contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
			action: ({ reads }) => {
				if (this.visitors.set(reads)) this.caches.readersChanged();
				return OK;
			},
		},
		serveFilesAt: {
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: `serve files at {where: ${DOMAIN_ROUTE}} from {loc: ${DOMAIN_FILE_TREE}}`,
			description:
				"Serves the files of the directory on the feature's web server under the route. A caller needs permission to read served files, and each file is sent with the artifact policy while the server serves `/rpc` calls, which the RPC option turns on. Fails with the reason when the files can't be served.",
			alsoRequires: [READ_FILES_ACTION],
			// A mount is the server's in-memory state, and the Endpoint recording it is actuality's own
			// bookkeeping, which a type holding `observesActuality` states, so the contract's list stays empty.
			contract: { actionType: OUTSIDE_ACTION.activate, changes: [] },
			action: ({ where, loc }) => this.mounting(`the files of ${loc} at ${where}`, (server) => server.addFolder(loc, where, filesFrom(loc), ...this.servedFolderGates(server))),
		},
	});

	/** What a server of this instance serves by the settings of its options, with what visitors may do as it is when a request arrives. */
	private servingBy(settings: Omit<TServing, "allowedWithoutDelegation" | "withdrawn">): TServing {
		const visitors = () => this.visitors;
		return {
			...settings,
			get allowedWithoutDelegation() {
				return visitors().allowed;
			},
			get withdrawn() {
				return visitors().withdrawn;
			},
		};
	}

	/** The feature's server, which its start cycle made. */
	private server(): IWebServer {
		return heldServer(this.getWorld().runtime, WEB_SERVER_STEPPER);
	}

	/** Mounts what a step serves on the feature's server, failing the step with why where the mount is refused. */
	private mounting(what: string, mount: (server: IWebServer) => void) {
		try {
			mount(this.server());
			return OK;
		} catch (e) {
			return actionNotOK(`${what} couldn't be served: ${errorDetail(e)}`);
		}
	}

	/** The middleware each request for a file of a folder a step serves on `server` passes: the read the file requires, and the
	 *  artifact policy while the feature's server dispatches `/rpc` calls, as the RPC option states. */
	private servedFolderGates(server: IWebServer): MiddlewareHandler[] {
		return servedFolderGates({ runtime: this.getWorld().runtime, served: server, dispatchesRpc: () => this.stepRegistry !== undefined });
	}

	/** A server for this instance: its files, its store, and who it admits, as every server of this instance has them. */
	newServer(): IWebServer {
		const world = this.getWorld();
		return newServer(
			world,
			this.serving,
			{
				proved: (c) => provedRead(c, world.runtime, this.serving),
				called: (c) => calledRead(c, world.runtime, this.serving),
				largeBody: (c) => largeBodyRefusal(c, world.runtime, this.serving),
			},
			this.caches,
		);
	}

	/** The event stream of `server`, and the `/rpc` calls it carries, each request verified through actuality's authority. */
	eventStream(server: IWebServer): SSETransport {
		const { eventLogger, runtime } = this.getWorld();
		return new SSETransport({ webserver: server, eventLogger, runtime, verifier: capabilityVerifier(runtime, server), writesInFlight: FOLLOWER_WRITES_IN_FLIGHT });
	}

	/** The servers that last the whole of actuality, apart from each feature's. */
	actualityServers: IWebServer[] = [];

	/** A server of this instance that lasts the whole of actuality, apart from each feature's: it serves RPC, carries its
	 *  own event stream, serves what `mount` adds, and closes as actuality ends unless actuality stays. */
	async serveForActuality(why: string, port: number, mount: (server: IWebServer) => void): Promise<ITransport> {
		const server = this.newServer();
		const transport = this.eventStream(server);
		this.serveRpc(server, transport);
		mount(server);
		await server.listen(why, port, this.hostname);
		this.actualityServers.push(server);
		return transport;
	}

	/** Serves RPC calls to actuality's steps on a server's transport, under the authority each request presents, and returns
	 *  the registry that dispatches them. */
	serveRpc(webserver: IWebServer, transport: ITransport): StepRegistry {
		const { runtime } = this.getWorld();
		const verifier = capabilityVerifier(runtime, webserver);
		return serveRpc({ world: this.getWorld(), steppers: this.steppers, webserver, transport, verifier });
	}

	/** Refuses a bind that a caveat of the call in force doesn't admit (review C2): the host this server binds, which is the loopback
	 *  interface where its options don't name one, and `port`. */
	private admitListen(why: string, port: number): void {
		admitOpening({ action: CAVEATED_ACTION.listen, what: `the web server for ${why}`, host: this.hostname, port });
	}

	async listen(why: string) {
		if (!this.webserver) throw new Error("WebServerStepper: the web server doesn't exist yet. It is created when a feature starts, so call listen within a feature.");
		// A port that already listens isn't bound again, and a call for a listen its caveats don't admit is still refused; any other listen
		// is admitted where the server binds.
		if (listeningPorts().has(this.port)) return this.admitListen(why, this.port);
		// A held port fails the bind, naming what holds it: only whoever holds the authority to stop an instance may stop it.
		await this.webserver.listen(why, this.port, this.hostname);
	}
}

/** The headers of a response that no cache keeps. */
const UNKEPT = { [CACHE_FIELD.control]: CACHED.unkept };

/** The purpose of a folder of files a step serves. */
const filesFrom = (loc: string): TRoutePurpose => ({ description: `Files from ${loc}` });

export default WebServerStepper;
