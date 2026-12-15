import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { tmpdir } from "node:os";
import { createServer, request } from "node:http";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ServerHono } from "./server-hono.js";
import { systemClock } from "@haibun/core/lib/actuality/adapters/system-clock.js";
import { QuadStore, newStoreChain } from "@haibun/core/lib/quad-store.js";
import { EndpointLabels, WEB_SERVER_PORT_OPTION, misdirected, PRESENTED_AUTHORITY_HEADER, REQUEST_BODY_LIMIT_BYTES, UNPROVED_BODY_LIMIT_BYTES } from "../domains/web-server.js";
import type { TServing } from "../pipelines/server-settings.js";
import { PRODUCTION } from "@haibun/core/lib/domains/dev-mode.js";
import { whyNotSignedInOnly } from "./auth.js";
import { basicAuthUsers } from "@haibun/core/lib/domains/basic-auth.js";
import { eventHubOfTest, freePort, callOfTest } from "@haibun/core/lib/test/lib.js";
import { recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { storeDeclaring, TEST_LEVELS } from "@haibun/core/lib/test/declared-types.js";
import { ActionSchema, readAction } from "@haibun/core/lib/domains/actions.js";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { callerAt, inCall, inStep, readingAt, runAuthorizedWith, runInCall, runReadingAt } from "@haibun/core/lib/domains/capability-context.js";
import { pageBound } from "@haibun/core/lib/quad-types.js";
import { ACTION_BEGIN, RPC_ROUTE } from "@haibun/core/lib/transport/domains/rpc-wire.js";

const mockLogger = eventHubOfTest();

const P = { description: "test route" };
/** A server that names an empty list of origins and admits every visitor. */
const OPEN: TServing = { origins: [], allowedWithoutDelegation: [], admitted: [], originalUrlSecret: undefined };
/** The component whose route the suite serves, and the call its delegation holds: a read of private records. */
const STATUS_LIST = "status-list";
const componentCallOf = (component: string) => {
	if (component !== STATUS_LIST) throw new Error(`${component} doesn't hold its delegation`);
	return callerAt({ held: [readAction(Access.private)], principal: "did:example:status-list" });
};
/** The origin of a named server. */
const NAMED = "https://example.org";

describe("ServerHono", () => {
	let server: ServerHono;
	let store: QuadStore;

	beforeEach(() => {
		store = storeDeclaring({ [EndpointLabels.Endpoint]: { id: "url" } }, TEST_LEVELS);
		server = new ServerHono(mockLogger, "/tmp", () => store, systemClock, OPEN, componentCallOf);
	});

	afterEach(async () => {
		await server.close();
	});

	describe("constructor", () => {
		it("creates Hono app", () => {
			expect(server.app).toBeDefined();
		});
	});

	describe("addRoute", () => {
		it("adds GET route", () => {
			server.addRoute("get", "/test", P, (c) => c.text("ok"));
			expect(server.mounted.get["/test"]).toBeDefined();
		});

		it("throws on duplicate route", () => {
			server.addRoute("get", "/test", P, (c) => c.text("ok"));
			expect(() => server.addRoute("get", "/test", P, (c) => c.text("ok2"))).toThrow("already mounted");
		});

		it("throws on invalid path characters", () => {
			expect(() => server.addRoute("get", "/test<script>", P, (c) => c.text("ok"))).toThrow("illegal characters");
		});

		it("throws when purpose is missing", () => {
			expect(() => (server as unknown as { addRoute: (...a: unknown[]) => void }).addRoute("get", "/test2", undefined, (c: unknown) => c)).toThrow(
				"purpose.description is required",
			);
		});

		it("throws when purpose.description is empty", () => {
			expect(() => server.addRoute("get", "/test3", { description: "" }, (c) => c.text("ok"))).toThrow("purpose.description is required");
		});

		it("allows path parameters", () => {
			server.addRoute("get", "/users/:id", P, (c) => c.text("ok"));
			expect(server.mounted.get["/users/:id"]).toBeDefined();
		});

		it("allows .well-known paths with single dot", () => {
			server.addRoute("get", "/.well-known/context.jsonld", P, (c) => c.text("ok"));
			expect(server.mounted.get["/.well-known/context.jsonld"]).toBeDefined();
		});

		it("throws on path traversal with double dots", () => {
			expect(() => server.addRoute("get", "/../../etc/passwd", P, (c) => c.text("ok"))).toThrow("multiple dots");
		});

		it("throws on double dot in any segment", () => {
			expect(() => server.addRoute("get", "/safe/../secret", P, (c) => c.text("ok"))).toThrow("multiple dots");
		});

		it("throws on multiple dots in filename", () => {
			expect(() => server.addRoute("get", "/path/file..ext", P, (c) => c.text("ok"))).toThrow("multiple dots");
		});

		const settled = () => new Promise((r) => setTimeout(r, 0)); // let the mount's fire-and-forget persist complete

		it("persists a service route as an Endpoint record classed 'service'", async () => {
			server.addRoute("get", "/sse", { ...P, service: true }, (c) => c.text("ok"));
			await settled();
			const ep = await recordOf(store, EndpointLabels.Endpoint, "/sse", AccessQuery.all);
			expect(ep?.endpointClass).toBe("service");
		});

		it("persists a mounted route as a single Endpoint record with its descriptor", async () => {
			server.addRoute("get", "/.well-known/did.json", { description: "DID document resolution" }, (c) => c.text("ok"));
			await settled();
			const ep = await recordOf(store, EndpointLabels.Endpoint, "/.well-known/did.json", AccessQuery.all);
			expect(ep?.url).toBe("/.well-known/did.json");
			expect(ep?.method).toBe("GET");
			expect(ep?.description).toBe("DID document resolution");
			expect(ep?.endpointClass).toBe("route");
			expect(ep?.generatedAtTime).toBeDefined();
		});
	});

	describe("addRpcMethods", () => {
		const read = { action: ActionSchema.parse("Fam:read"), handle: () => Promise.resolve("read") };

		it("serves a family's methods by their full names only, and records the family as a service Endpoint", async () => {
			server.addRpcMethods("fam.", { description: "a family" }, { read });
			expect(server.rpcMethod("fam.read")).toBe(read);
			expect(server.rpcMethod("fam.write"), "a name the family doesn't serve").toBeUndefined();
			expect(server.rpcMethod("other.read"), "a name outside every family").toBeUndefined();
			await new Promise((r) => setTimeout(r, 0));
			expect(await recordOf(store, EndpointLabels.Endpoint, "/rpc/fam.*", AccessQuery.all)).toMatchObject({ description: "a family", endpointClass: "service" });
		});

		it("refuses a prefix that doesn't end in a dot, and a family already served", () => {
			expect(() => server.addRpcMethods("fam", P, { read })).toThrow('a family\'s prefix ends in ".", not "fam"');
			server.addRpcMethods("fam.", P, { read });
			expect(() => server.addRpcMethods("fam.", P, { read })).toThrow("the fam. family is already served");
		});

		it("goes with the feature's mounts", () => {
			server.addRpcMethods("fam.", P, { read });
			server.clearMounted();
			expect(server.rpcMethod("fam.read")).toBeUndefined();
		});
	});

	it("doesn't serve a route that ends the process, since ending it is a step that takes WebServer:stop", async () => {
		expect((await server.app.request("/stop", { method: "POST" })).status).toBe(404);
	});

	it("states when it last served a request from outside, which the handshake a supervisor reads isn't", async () => {
		const AT = Date.UTC(2026, 11, 6);
		const timed = new ServerHono(mockLogger, "/tmp", () => store, { ...systemClock, now: () => AT }, OPEN, componentCallOf);
		timed.addRoute("get", "/test", P, (c) => c.text("ok"));
		expect(timed.lastRequestAt).toBeNull();
		await timed.app.request(`${RPC_ROUTE}${ACTION_BEGIN}`, { method: "POST" });
		expect(timed.lastRequestAt, "the handshake isn't counted").toBeNull();
		await timed.app.request("/test");
		expect(timed.lastRequestAt).toBe(new Date(AT).toISOString());
		await timed.close();
	});

	describe("clearMounted", () => {
		it("resets mounted map and allows re-registration", () => {
			server.addRoute("get", "/test", P, (c) => c.text("ok"));
			expect(server.mounted.get["/test"]).toBeDefined();
			server.clearMounted();
			expect(server.mounted.get["/test"]).toBeUndefined();
			server.addRoute("get", "/test", P, (c) => c.text("ok2"));
			expect(server.mounted.get["/test"]).toBeDefined();
		});
	});

	describe("listen/close", () => {
		it("throws on invalid port", () => {
			expect(() => server.listen("test", -1, LOOPBACK_INTERFACE)).toThrow("takes a port above 0");
			expect(() => server.listen("test", NaN, LOOPBACK_INTERFACE)).toThrow("takes a port above 0");
		});

		it("refuses a port that another server of the process or another process holds, and states how to serve elsewhere", async () => {
			const port = await freePort();
			const occupant = createServer().listen(port, LOOPBACK_INTERFACE);
			await once(occupant, "listening");
			await expect(server.listen("test", port, LOOPBACK_INTERFACE)).rejects.toThrow(WEB_SERVER_PORT_OPTION);
			occupant.close();
			await server.listen("test", port, LOOPBACK_INTERFACE);
			await expect(new ServerHono(mockLogger, "/tmp", () => store, systemClock, OPEN, componentCallOf).listen("again", port, LOOPBACK_INTERFACE)).rejects.toThrow(
				WEB_SERVER_PORT_OPTION,
			);
			await server.close();
		});

		it("listens on a free port and closes", async () => {
			const port = await freePort();
			await server.listen("test", port, LOOPBACK_INTERFACE);
			expect(server.port).toBe(port);
			await server.close();
		});

		it("counts each request it is serving as in flight, a live stream among them, apart from the handshake a supervisor reads", async () => {
			const port = await freePort();
			const served = new ServerHono(mockLogger, "/tmp", () => store, systemClock, OPEN, componentCallOf);
			const answering = Promise.withResolvers<void>();
			served.addRoute("get", "/query", P, async (c) => {
				await answering.promise;
				return c.text("the record");
			});
			let endStream: (() => void) | undefined;
			served.addRoute("get", "/stream", P, () => {
				const stream = new Response(
					new ReadableStream<Uint8Array>({
						start: (controller) => {
							controller.enqueue(new TextEncoder().encode("the first event\n\n"));
							endStream = () => {
								controller.close();
								endStream = undefined;
							};
						},
					}),
					{ headers: { "Content-Type": "text/event-stream" } },
				);
				return stream;
			});
			await served.listen("a space's server", port, LOOPBACK_INTERFACE);
			expect(served.requestsInFlight, "a server that has served nothing serves none now").toBe(0);
			const query = fetch(`http://127.0.0.1:${port}/query`);
			await vi.waitFor(() => expect(served.requestsInFlight).toBe(1), { timeout: 5_000 });
			const events = (await (await fetch(`http://127.0.0.1:${port}/stream`)).body?.getReader()) ?? undefined;
			await events?.read();
			expect(served.requestsInFlight, "a stream the server holds open is a request it serves").toBe(2);
			expect((await fetch(`http://127.0.0.1:${port}${RPC_ROUTE}${ACTION_BEGIN}`, { method: "POST" })).status, "the handshake is served").toBeLessThan(500);
			expect(served.requestsInFlight, "the handshake a supervisor reads isn't a request the server serves").toBe(2);
			answering.resolve();
			await query;
			expect(served.requestsInFlight, "a request whose response ended is no longer served").toBe(1);
			endStream?.();
			while (!(await events?.read())?.done);
			await vi.waitFor(() => expect(served.requestsInFlight, "a stream that ended is no longer served").toBe(0), { timeout: 5_000 });
			await served.close();
		});

		it("serves a request as a request of its own, which doesn't gain the step, the authority, the principal or the read of the step that started it listening", async () => {
			const port = await freePort();
			server.addRoute("get", "/as", P, async (c) => {
				const read = await Promise.resolve()
					.then(readingAt)
					.then(String, (e: unknown) => `refused: ${String(e)}`);
				return c.json({ step: String(inCall()?.step?.seqPath), authorized: inCall()?.held, as: String(inCall()?.principal), read });
			});
			await runAuthorizedWith(["*"], () =>
				runReadingAt(undefined, () =>
					runInCall({ ...callOfTest(), principal: "did:example:instance", step: undefined }, () =>
						runInCall(inStep(inCall(), { seqPath: "0.1.0.3", reportsAt: undefined }), () => server.listen("test", port, LOOPBACK_INTERFACE)),
					),
				),
			);
			const seen = await (await fetch(`http://127.0.0.1:${port}/as`)).json();
			expect(seen).toEqual({ step: "undefined", authorized: [], as: "undefined", read: expect.stringMatching(/^refused: .*requires a read action/) });
		});

		it("reads a request's address from its connection, which a header the sender writes doesn't change", async () => {
			const port = await freePort();
			server.addRoute("get", "/address", P, (c) => c.text(String(server.remoteAddressOf(c))));
			await server.listen("test", port, LOOPBACK_INTERFACE);
			const answered = await fetch(`http://127.0.0.1:${port}/address`, { headers: { "x-forwarded-for": "203.0.113.9" } });
			expect(await answered.text()).toBe("127.0.0.1");
		});

		it("runs a route whose purpose states a read as a reader at that level", async () => {
			const port = await freePort();
			server.addRoute("get", "/public", { ...P, reads: Access.public }, (c) => c.json({ read: readingAt(), authorized: inCall()?.held }));
			await server.listen("test", port, LOOPBACK_INTERFACE);
			expect(await (await fetch(`http://127.0.0.1:${port}/public`)).json()).toEqual({ read: Access.public, authorized: [readAction(Access.public)] });
		});

		it("runs a component's route under the call its delegation holds, refuses it where the component doesn't hold one, and records the component", async () => {
			server.addRoute("get", "/statuslists/:id", { ...P, component: STATUS_LIST }, (c) => c.json({ read: readingAt(), principal: inCall()?.principal }));
			expect(await (await server.app.request("/statuslists/1")).json()).toEqual({ read: Access.private, principal: "did:example:status-list" });
			expect(() => server.addRoute("get", "/components/status-list", P, (c) => c.text("read")), "a route under the components' targets").toThrow("is under /components");
			expect(() => server.addRoute("get", "/Components/status-list", P, (c) => c.text("read")), "in another letter case").toThrow("is under /components");
			server.addRoute("get", "/elsewhere", { ...P, component: "unheld" }, (c) => c.text("read"));
			expect((await server.app.request("/elsewhere")).status, "a route of a component without its delegation").toBe(500);
			const endpoints = (await store.readRecords({ accessLevel: AccessQuery.all, label: EndpointLabels.Endpoint, bound: pageBound(50), offset: 0 })).vertices;
			expect(endpoints.find(({ url }) => url === "/statuslists/:id")?.component).toBe(STATUS_LIST);
		});

		it("refuses a body past its limit before a route reads it, with a smaller limit for a request without a proof", async () => {
			let read = false;
			server.addRoute("post", "/takes", P, async (c) => {
				read = true;
				return c.text(await c.req.text());
			});
			const proving = { [PRESENTED_AUTHORITY_HEADER]: "a proof" };
			const past = await server.app.request("/takes", { method: "POST", headers: proving, body: "x".repeat(REQUEST_BODY_LIMIT_BYTES + 1) });
			expect([past.status, read], "a request that presents a proof, past the request limit").toEqual([413, false]);
			const unproved = await server.app.request("/takes", { method: "POST", body: "x".repeat(UNPROVED_BODY_LIMIT_BYTES + 1) });
			expect([unproved.status, read], "a request without a proof, past the smaller limit").toEqual([413, false]);
			expect((await server.app.request("/takes", { method: "POST", body: "within" })).status).toBe(200);
		});

		it("on any interface, serves a request addressed to a loopback name in development or to a named origin's host, and refuses a name that rebinds to the machine", async () => {
			const port = await freePort();
			const named = new ServerHono(mockLogger, "/tmp", () => store, systemClock, { ...OPEN, origins: [NAMED] }, componentCallOf);
			named.addRoute("get", "/here", P, (c) => c.text("here"));
			await named.listen("test", port, "0.0.0.0");
			const addressedTo = async (host: string) => (await named.app.request(`http://${host}/here`)).status;
			expect([await addressedTo(`localhost:${port}`), await addressedTo(`127.0.0.1:${port}`), await addressedTo(`[::1]:${port}`), await addressedTo("example.org")]).toEqual([
				200, 200, 200, 200,
			]);
			expect([await addressedTo(`rebound.example:${port}`), await addressedTo(`127.0.0.1.rebound.example:${port}`), await addressedTo("example.org:8443")]).toEqual([
				421, 421, 421,
			]);
			const refused = await named.app.request("http://rebound.example/here");
			expect(await refused.text(), "the refusal names the hosts served and the remedy").toBe(misdirected([NAMED], "rebound.example"));
			const overSocket = (host: string) =>
				new Promise<number | undefined>((done, failed) =>
					request({ host: LOOPBACK_INTERFACE, port, path: "/here", headers: { host } }, (res) => done(res.resume().statusCode))
						.on("error", failed)
						.end(),
				);
			expect([await overSocket(`localhost:${port}`), await overSocket(`rebound.example:${port}`)], "over a loopback connection").toEqual([200, 421]);
			await named.close();
		});

		it("in production, serves a request addressed to a named origin's host and not one addressed to a loopback name", async () => {
			vi.stubEnv("NODE_ENV", PRODUCTION);
			try {
				const named = new ServerHono(mockLogger, "/tmp", () => store, systemClock, { ...OPEN, origins: [NAMED] }, componentCallOf);
				named.addRoute("get", "/here", P, (c) => c.text("here"));
				const addressedTo = async (host: string) => (await named.app.request(`http://${host}/here`)).status;
				expect([await addressedTo("example.org"), await addressedTo("localhost:8123")]).toEqual([200, 421]);
			} finally {
				vi.unstubAllEnvs();
			}
		});
	});

	describe("checkAddStaticFolder", () => {
		it("throws if folder missing", () => {
			expect(() => server.checkAddStaticFolder("", "/static", P)).toThrow("relativeFolder is required");
		});

		it("throws if mountAt missing", () => {
			expect(() => server.checkAddStaticFolder("public", "", P)).toThrow("mountAt is required");
		});

		it("records a folder it serves as an Endpoint with its purpose, as a route is, and refuses one without a purpose", async () => {
			server.addKnownStaticFolder(tmpdir(), "/files", { description: "files a test serves" });
			server.checkAddIndexFolder(".", "/listing", { description: "an index a test serves" });
			await new Promise((r) => setTimeout(r, 0)); // the mount's persist is fire-and-forget
			expect(await recordOf(store, EndpointLabels.Endpoint, "/files", AccessQuery.all)).toMatchObject({ method: "GET", description: "files a test serves" });
			expect(await recordOf(store, EndpointLabels.Endpoint, "/listing", AccessQuery.all)).toMatchObject({ method: "GET", description: "an index a test serves" });
			expect(() => server.addKnownStaticFolder(tmpdir(), "/unstated", { description: "" })).toThrow("purpose.description is required");
		});

		it("serves only a folder its base holds, lists only what is under it, and lists a name as text", async () => {
			const base = testTempDir("served-");
			mkdirSync(join(base, "shown"));
			writeFileSync(join(base, "shown", "<b>named.txt"), "");
			const held = new ServerHono(mockLogger, base, () => store, systemClock, OPEN, componentCallOf);
			expect(() => held.checkAddStaticFolder("../..", "/out", P)).toThrow(`ServerHono: ../.. leads out of ${base}`);
			expect(() => held.checkAddIndexFolder("..", "/out", P)).toThrow(`ServerHono: .. leads out of ${base}`);
			held.checkAddIndexFolder("shown", "/listing", P);
			const listing = await (await held.app.request("/listing/")).text();
			expect(listing).toContain("&lt;b&gt;named.txt");
			expect(listing).not.toContain("<b>");
			expect((await held.app.request("/listing/%2e%2e/%2e%2e/")).status, "a request that leads out of the folder").toBe(404);
		});

		it("gates the files a folder at the root holds, and passes a request for a route beside it to that route", async () => {
			const base = testTempDir("rooted-");
			writeFileSync(join(base, "page.html"), "a page");
			const rooted = new ServerHono(mockLogger, base, () => store, systemClock, OPEN, componentCallOf);
			rooted.checkAddStaticFolder(".", "/", P, (c) => Promise.resolve(c.text("held back", 403)));
			rooted.addRoute("get", "/beside", P, (c) => c.text("beside"));
			expect((await rooted.app.request("/page.html")).status, "a file the folder holds").toBe(403);
			expect(await (await rooted.app.request("/beside")).text(), "a route mounted after the folder").toBe("beside");
		});

		it("serves a request for a folder only once the folder's gates pass it", async () => {
			server.addKnownStaticFolder(tmpdir(), "/held", { description: "files a gate holds" }, (c) => Promise.resolve(c.text("held back", 403)));
			for (const path of ["/held", "/held/any.png"]) {
				const answered = await server.app.request(path);
				expect(answered.status, path).toBe(403);
				expect(await answered.text()).toBe("held back");
			}
		});
	});
});

describe("a server that admits people by basic auth", () => {
	const ADMITTED = "reader:a-password-for-this-test";
	/** The origin of these servers. */
	const SITE = "https://site.test";
	const signIn = (entry: string) => ({ authorization: `Basic ${Buffer.from(entry).toString("base64")}` });
	const serving = () => {
		const server = new ServerHono(
			mockLogger,
			"/tmp",
			() => new QuadStore(newStoreChain()),
			systemClock,
			{ ...OPEN, origins: [SITE], admitted: basicAuthUsers(ADMITTED) },
			componentCallOf,
		);
		server.addRoute("get", "/held", { description: "a route every feature might add" }, (c) => c.text("held"));
		return server.app;
	};

	it("refuses a request that doesn't sign in 401, on every route, before the route reads it", async () => {
		expect((await serving().request("/held")).status).toBe(401);
		expect((await serving().request("/a-route-a-later-feature-adds")).status).toBe(401);
		expect((await serving().request("/held", { headers: signIn("reader:another-password") })).status).toBe(401);
	});

	it("serves a request that signs in", async () => {
		expect(await (await serving().request("/held", { headers: signIn(ADMITTED) })).text()).toBe("held");
	});

	it("still requires a sign-in after a feature's routes are cleared, since the next feature's routes are as held", async () => {
		const server = new ServerHono(mockLogger, "/tmp", () => new QuadStore(newStoreChain()), systemClock, { ...OPEN, admitted: basicAuthUsers(ADMITTED) }, componentCallOf);
		server.clearMounted();
		expect((await server.app.request("/held")).status).toBe(401);
	});

	it("passes the check that an address requires every visitor to sign in, which an open server fails with what to change", async () => {
		const asking = serving();
		expect(await whyNotSignedInOnly("https://site.test/held", (at) => Promise.resolve(asking.request(at)))).toBeUndefined();
		const open = new ServerHono(mockLogger, "/tmp", () => new QuadStore(newStoreChain()), systemClock, { ...OPEN, origins: [SITE] }, componentCallOf);
		open.addRoute("get", "/held", { description: "a route anyone reaches" }, (c) => c.text("held"));
		expect(await whyNotSignedInOnly("https://site.test/held", (at) => Promise.resolve(open.app.request(at)))).toBe(
			"https://site.test/held returned 200 without a sign-in; it must return 401. Put basic auth on its proxy, or set the web server's BASIC_AUTH option.",
		);
		expect(await whyNotSignedInOnly("https://site.test/held", () => Promise.reject(new Error("getaddrinfo ENOTFOUND site.test")))).toBe(
			"Couldn't check that https://site.test/held requires visitors to sign in: getaddrinfo ENOTFOUND site.test. Check the address and that its proxy is running.",
		);
	});

	it("names people by user:password entries, and refuses an entry that isn't one without repeating it", () => {
		expect(basicAuthUsers("reader:one,writer:two:with-a-colon")).toEqual([
			{ username: "reader", password: "one" },
			{ username: "writer", password: "two:with-a-colon" },
		]);
		expect(() => basicAuthUsers("reader:one,a-secret-without-a-user")).toThrow("basic auth entry 2 isn't user:password");
	});
});

describe("global middleware order across every mounting method", () => {
	const ADMITTED = "reader:a-password-for-this-test";
	const ORIGIN = "https://example.org";
	const authHeader = { authorization: `Basic ${Buffer.from(ADMITTED).toString("base64")}` };

	/** Mounts one route through every mounting method on `IWebServer` and returns their request paths and methods. */
	function mountEveryWay(baseDir: string, options: TServing) {
		mkdirSync(join(baseDir, "static"), { recursive: true });
		mkdirSync(join(baseDir, "indexed"), { recursive: true });
		mkdirSync(join(baseDir, "known"), { recursive: true });
		writeFileSync(join(baseDir, "static", "page.txt"), "static");
		writeFileSync(join(baseDir, "indexed", "page.txt"), "indexed");
		writeFileSync(join(baseDir, "known", "page.txt"), "known");
		const store = storeDeclaring({ [EndpointLabels.Endpoint]: { id: "url" } }, TEST_LEVELS);
		const server = new ServerHono(mockLogger, baseDir, () => store, systemClock, options, componentCallOf);
		server.addRoute("post", "/by-route", P, (c) => c.text("ok"));
		server.addRouteIfAbsent("post", "/by-route-if-absent", P, (c) => c.text("ok"));
		server.addAll("/by-all", P, (c) => c.text("ok"));
		server.checkAddStaticFolder("static", "/by-static", P);
		server.checkAddIndexFolder("indexed", "/by-index", P);
		server.addKnownStaticFolder(join(baseDir, "known"), "/by-known", P);
		const mounted = [
			{ method: "POST", path: "/by-route" },
			{ method: "POST", path: "/by-route-if-absent" },
			{ method: "POST", path: "/by-all" },
			{ method: "GET", path: "/by-all/sub" },
			{ method: "GET", path: "/by-static/page.txt" },
			{ method: "GET", path: "/by-index/" },
			{ method: "GET", path: "/by-known/page.txt" },
		] as const;
		return { server, mounted };
	}

	it("enforces host admission and unproved and proved body limits on every mounted route", async () => {
		const { server, mounted } = mountEveryWay(testTempDir("mw-order-"), { ...OPEN, origins: [ORIGIN] });
		const oversizedUnproved = "x".repeat(UNPROVED_BODY_LIMIT_BYTES + 1);
		for (const { method, path } of mounted) {
			const ok = await server.app.request(`${ORIGIN}${path}`, { method });
			expect(ok.status, `${method} ${path} valid host`).toBe(200);
			const badHost = await server.app.request(`https://evil.example${path}`, { method });
			expect(badHost.status, `${method} ${path} disallowed host`).toBe(421);
			const anonymousOver = await server.app.request(`${ORIGIN}${path}`, { method: "POST", body: oversizedUnproved });
			expect(anonymousOver.status, `${path} unproved body over limit`).toBe(413);
			const provedOver = await server.app.request(`${ORIGIN}${path}`, {
				method: "POST",
				headers: { [PRESENTED_AUTHORITY_HEADER]: "a proof", "content-length": String(REQUEST_BODY_LIMIT_BYTES + 1) },
				body: "x",
			});
			expect(provedOver.status, `${path} proved body over limit`).toBe(413);
		}
	});

	it("enforces basic auth before serving every mounted route", async () => {
		// ServerHono applies basicAuth to "*" without exempting routes; list any future exemption here explicitly.
		const { server, mounted } = mountEveryWay(testTempDir("mw-auth-"), { ...OPEN, origins: [ORIGIN], admitted: basicAuthUsers(ADMITTED) });
		for (const { method, path } of mounted) {
			const unauthenticated = await server.app.request(`${ORIGIN}${path}`, { method });
			expect(unauthenticated.status, `${method} ${path} unauthenticated`).toBe(401);
			const authenticated = await server.app.request(`${ORIGIN}${path}`, { method, headers: authHeader });
			expect(authenticated.status, `${method} ${path} authenticated`).toBe(200);
		}
	});
});
