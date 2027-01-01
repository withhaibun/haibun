import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { tmpdir } from "node:os";
import { createServer, request } from "node:http";
import { once } from "node:events";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { streamSSE } from "hono/streaming";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { POLICY_HEADER, reachPolicy } from "@haibun/core/lib/domains/page-reach.js";
import {
	dotDotPathRefusal,
	illegalPathCharactersRefusal,
	MOUNT_AT_REQUIRED,
	portNotWholeRefusal,
	PURPOSE_DESCRIPTION_REQUIRED,
	reservedPathRefusal,
	routeAlreadyMountedRefusal,
	rpcFamilyRegisteredRefusal,
	rpcPrefixRefusal,
	type ServerHono,
} from "./server-hono.js";
import { systemClock } from "@haibun/core/lib/actuality/adapters/system-clock.js";
import { QuadStore, newStoreChain } from "@haibun/core/lib/quad-store.js";
import {
	EndpointLabels,
	HEADERS_TOO_LARGE_SAID,
	WEB_SERVER_PORT_OPTION,
	misdirected,
	PRESENTED_AUTHORITY_HEADER,
	REQUEST_BODY_LIMIT_BYTES,
	REQUEST_HEADERS_LIMIT_BYTES,
	ROUTE_READS,
	UNPROVED_BODY_LIMIT_BYTES,
	HEALTH_ROUTE,
} from "../domains/web-server.js";
import type { Context } from "../ports.js";
import type { TServing } from "../pipelines/server-settings.js";
import { PRODUCTION } from "@haibun/core/lib/domains/dev-mode.js";
import { actionRefuted, actionUnresponsive } from "@haibun/core/lib/domains/util.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { ASKS_TO_SIGN_IN, signInRequired } from "./auth.js";
import { basicAuthUsers, malformedBasicAuthEntry } from "@haibun/core/lib/domains/basic-auth.js";
import { aTurn, freePort, callOfTest, turnRefusalFrom } from "@haibun/core/lib/test/lib.js";
import { TURN_HEADER, turnHeader, unboundRoute, UNSIGNED_TURN } from "@haibun/core/lib/transport/domains/turn-header.js";
import { EventLogger } from "@haibun/core/lib/steps/pipelines/event-logger.js";
import { serverOfTest } from "../test/server-of-test.js";
import { recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { storeDeclaring, TEST_LEVELS } from "@haibun/core/lib/test/declared-types.js";
import { ActionSchema, NamedActionSchema, readAction } from "@haibun/core/lib/domains/actions.js";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { callerAt, inCall, inStep, readerAt, readingAt, runAuthorizedWith, runInCall, runReadingAt, turnBound } from "@haibun/core/lib/domains/capability-context.js";
import { pageBound } from "@haibun/core/lib/quad-types.js";
import { ACTION_BEGIN, REFUSED_INVOCATION, RPC_ROUTE } from "@haibun/core/lib/transport/domains/rpc-wire.js";

const P = { description: "test route" };
/** The component whose route the suite serves, and the call its delegation holds: a read of confidential records. */
const STATUS_LIST = "status-list";
const componentCallOf = (component: string) => {
	if (component !== STATUS_LIST) throw new Error(`${component} doesn't hold its delegation`);
	return callerAt({ held: [readAction(Access.confidential)], principal: "did:example:status-list" });
};
/** The origin of a named server. */
const NAMED = "https://example.org";

describe("ServerHono", () => {
	let server: ServerHono;
	let store: QuadStore;

	beforeEach(() => {
		store = storeDeclaring({ [EndpointLabels.Endpoint]: { id: "url" } }, TEST_LEVELS);
		server = serverOfTest(store, { calls: { component: componentCallOf } });
	});

	afterEach(async () => {
		await server.close();
	});

	describe("a request of a page that a model's turn acted on", () => {
		const TURN = aTurn(Access.confidential);
		/** Serves a route that reads, a route that acts, and one whose handler runs each call in its turn, and returns what each request of a page of the turn receives. */
		const requested = async (headers: Record<string, string>) => {
			const port = await freePort();
			const opened: Record<string, unknown> = {};
			const notes = (path: string) => (c: Context) => {
				opened[path] = turnBound();
				return c.text("served");
			};
			server.addRoute("get", "/read", { ...P, reads: ROUTE_READS.public }, notes("/read"));
			server.addRoute("post", "/act", P, notes("/act"));
			server.addRoute("post", "/call", { ...P, holdsTurn: true }, notes("/call"));
			await server.listen("test", port, LOOPBACK_INTERFACE);
			const at = (path: string, method: string) => fetch(`http://${LOOPBACK_INTERFACE}:${port}${path}`, { method, headers });
			return { opened, read: await at("/read", "GET"), act: await at("/act", "POST"), call: await at("/call", "POST") };
		};

		it("is refused by a route whose handler acts outside the turn, and served in the turn by each other route", async () => {
			const { opened, read, act, call } = await requested({ [TURN_HEADER]: turnHeader(TURN) });
			expect([read.status, act.status, call.status]).toEqual([200, REFUSED_INVOCATION, 200]);
			expect(await act.json()).toMatchObject({ ...turnRefusalFrom(unboundRoute("POST", "/act")) });
			expect(opened).toEqual({ "/read": TURN, "/call": TURN });
		});

		it("is served under the actions that the turn's statement states a person confirms", async () => {
			const held = { ...TURN, confirming: [NamedActionSchema.parse("Records:delete")] };
			expect((await requested({ [TURN_HEADER]: turnHeader(held) })).opened).toEqual({ "/read": held, "/call": held });
		});

		it("is served by each route where the turn opened at unrestricted, or where the request states none", async () => {
			const { opened, act } = await requested({ [TURN_HEADER]: turnHeader(aTurn(Access.unrestricted)) });
			expect([act.status, opened["/act"]]).toEqual([200, aTurn(Access.unrestricted)]);
		});

		const signed = turnHeader(TURN);
		const forged = encodeURIComponent(JSON.stringify({ ...TURN, agents: ["example:other"] }));
		it.each([
			{ name: "a level", header: Access.confidential },
			{ name: "a turn without a signature", header: forged },
			{ name: "another model's turn under the signature of this one", header: `${forged}${signed.slice(signed.lastIndexOf("."))}` },
		])("is refused where this instance didn't sign what it states, so a caller can't name the model of what it writes: $name", async ({ header }) => {
			const { opened, call } = await requested({ [TURN_HEADER]: header });
			expect([call.status, opened, await call.text()]).toEqual([400, {}, expect.stringContaining(UNSIGNED_TURN)]);
		});
	});

	describe("what a document of the server reaches", () => {
		const OWN = "frame-ancestors 'self'";
		const THROWN = "the handler failed";
		it("is stated on each response, whatever answers the request, beside the policy a route states", async () => {
			const [port, admitting] = [await freePort(), await freePort()];
			server.addRoute("get", "/route", P, (c) => c.html("<p>", 200, { [POLICY_HEADER]: OWN }));
			server.addRoute("get", "/thrown", P, () => {
				throw new Error(THROWN);
			});
			server.addRoute("get", "/stream", P, (c) => streamSSE(c, (events) => events.writeSSE({ data: "first" })));
			server.addRoute("get", "/raw", P, () => new Response("<p>", { headers: { [POLICY_HEADER]: OWN, "content-type": MEDIA_TYPE.html } }));
			server.addRoute("get", "/moved", P, () => Response.redirect(`http://${LOOPBACK_INTERFACE}:${port}/route`));
			await server.listen("test", port, LOOPBACK_INTERFACE);
			const signsIn = serverOfTest(new QuadStore(newStoreChain()), { serving: { admitted: basicAuthUsers("reader:one") } });
			await signsIn.listen("test", admitting, LOOPBACK_INTERFACE);
			const response = async (path: string, init: RequestInit = {}, at = port) => {
				const { status, headers, body } = await fetch(`http://${LOOPBACK_INTERFACE}:${at}${path}`, { redirect: "manual", ...init });
				await body?.cancel();
				return [status, headers.get(POLICY_HEADER)];
			};
			const reach = reachPolicy([]);
			expect(await response("/route")).toEqual([200, `${OWN}, ${reach}`]);
			expect(await response("/raw"), "a response a handler makes itself").toEqual([200, `${OWN}, ${reach}`]);
			expect(await response("/nowhere"), "no route").toEqual([404, reach]);
			expect(await response("/thrown"), "a handler that throws").toEqual([500, reach]);
			expect(await response("/stream"), "a stream").toEqual([200, reach]);
			expect(await response("/moved"), "a redirect, whose headers no handler may change").toEqual([302, reach]);
			expect(await response("/route", { method: "POST", body: "a".repeat(UNPROVED_BODY_LIMIT_BYTES + 1) }), "a body past its limit").toEqual([413, reach]);
			expect(await response("/", {}, admitting), "a request for a sign-in").toEqual([ASKS_TO_SIGN_IN, reach]);
			await signsIn.close();
		});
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
			expect(() => server.addRoute("get", "/test", P, (c) => c.text("ok2"))).toThrow(routeAlreadyMountedRefusal("get", "/test"));
		});

		it("mounts a route above one that is mounted below its path, and refuses a folder there, which serves every path below its own", () => {
			server.addRoute("get", "/kept/:id/part", P, (c) => c.text("a part"));
			server.addRoute("get", "/kept/:id", P, (c) => c.text("the whole"));
			expect(Object.keys(server.mounted.get)).toEqual(["/kept/:id/part", "/kept/:id"]);
			expect(() => server.addFolder(tmpdir(), "/kept", P)).toThrow(routeAlreadyMountedRefusal("get", "/kept"));
		});

		it("throws on invalid path characters", () => {
			expect(() => server.addRoute("get", "/test<script>", P, (c) => c.text("ok"))).toThrow(illegalPathCharactersRefusal("/test<script>"));
			expect(() => server.addRoute("get", "/test/*/below", P, (c) => c.text("ok")), "a wildcard ends a path").toThrow(illegalPathCharactersRefusal("/test/*/below"));
		});

		it("throws when purpose.description is empty", () => {
			expect(() => server.addRoute("get", "/test3", { description: "" }, (c) => c.text("ok"))).toThrow(PURPOSE_DESCRIPTION_REQUIRED);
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
			expect(() => server.addRoute("get", "/../../etc/passwd", P, (c) => c.text("ok"))).toThrow(dotDotPathRefusal("/../../etc/passwd"));
		});

		it("throws on double dot in any segment", () => {
			expect(() => server.addRoute("get", "/safe/../secret", P, (c) => c.text("ok"))).toThrow(dotDotPathRefusal("/safe/../secret"));
		});

		it("throws on multiple dots in filename", () => {
			expect(() => server.addRoute("get", "/path/file..ext", P, (c) => c.text("ok"))).toThrow(dotDotPathRefusal("/path/file..ext"));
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
			expect(() => server.addRpcMethods("fam", P, { read })).toThrow(rpcPrefixRefusal("fam"));
			server.addRpcMethods("fam.", P, { read });
			expect(() => server.addRpcMethods("fam.", P, { read })).toThrow(rpcFamilyRegisteredRefusal("fam."));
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

	it("states when it last served a request from outside, which the handshake and the health address that a supervisor reads aren't", async () => {
		const AT = Date.UTC(2026, 11, 6);
		const timed = serverOfTest(store, { clock: { ...systemClock, now: () => AT } });
		for (const path of ["/test", HEALTH_ROUTE]) timed.addRoute("get", path, P, (c) => c.text("ok"));
		expect(timed.lastRequestAt).toBeNull();
		await timed.app.request(`${RPC_ROUTE}${ACTION_BEGIN}`, { method: "POST" });
		await timed.app.request(HEALTH_ROUTE);
		expect(timed.lastRequestAt, "neither is counted").toBeNull();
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
			expect(() => server.listen("test", -1, LOOPBACK_INTERFACE)).toThrow(portNotWholeRefusal(-1));
			expect(() => server.listen("test", NaN, LOOPBACK_INTERFACE)).toThrow(portNotWholeRefusal(NaN));
		});

		it("refuses a port that another server of the process or another process holds, and states how to serve elsewhere", async () => {
			const port = await freePort();
			const occupant = createServer().listen(port, LOOPBACK_INTERFACE);
			await once(occupant, "listening");
			await expect(server.listen("test", port, LOOPBACK_INTERFACE)).rejects.toThrow(WEB_SERVER_PORT_OPTION);
			occupant.close();
			await server.listen("test", port, LOOPBACK_INTERFACE);
			await expect(serverOfTest(store).listen("again", port, LOOPBACK_INTERFACE)).rejects.toThrow(WEB_SERVER_PORT_OPTION);
			await server.close();
		});

		it("listens on a free port and closes", async () => {
			const port = await freePort();
			await server.listen("test", port, LOOPBACK_INTERFACE);
			expect(server.port).toBe(port);
			await server.close();
		});

		it("warns of a request whose headers are larger than it reads, and tells its sender why and what to do", async () => {
			const warned = vi.spyOn(EventLogger.prototype, "warn");
			const port = await freePort();
			await server.listen("test", port, LOOPBACK_INTERFACE);
			const response = await fetch(`http://${LOOPBACK_INTERFACE}:${port}/`, { headers: { cookie: `layout=${"x".repeat(REQUEST_HEADERS_LIMIT_BYTES)}` } });
			expect({ status: response.status, body: await response.text() }).toEqual({ status: 431, body: HEADERS_TOO_LARGE_SAID });
			expect(warned.mock.calls).toEqual([[HEADERS_TOO_LARGE_SAID]]);
			warned.mockRestore();
		});

		it("counts each request it is serving as in flight, a live stream among them, apart from the handshake a supervisor reads", async () => {
			const port = await freePort();
			const served = serverOfTest(store);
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
			server.addRoute("get", "/public", { ...P, reads: Access.unrestricted }, (c) => c.json({ read: readingAt(), authorized: inCall()?.held }));
			await server.listen("test", port, LOOPBACK_INTERFACE);
			expect(await (await fetch(`http://127.0.0.1:${port}/public`)).json()).toEqual({ read: Access.unrestricted, authorized: [readAction(Access.unrestricted)] });
		});

		it("runs a route that serves its request's reader in the call the request proves, and returns the refusal of a proof without running the route", async () => {
			const proving = serverOfTest(store, {
				calls: { proved: async (c) => (c.req.header("authorization") === undefined ? readerAt(Access.unrestricted) : c.text("the proof doesn't verify", 403)) },
			});
			let served = 0;
			proving.addRoute("get", "/kept", { ...P, reads: ROUTE_READS.proved }, (c) => c.json({ read: readingAt(), served: ++served }));
			expect(await (await proving.app.request("/kept")).json()).toEqual({ read: Access.unrestricted, served: 1 });
			const refused = await proving.app.request("/kept", { headers: { authorization: "a proof of another request" } });
			expect([refused.status, await refused.text(), served]).toEqual([403, "the proof doesn't verify", 1]);
			await proving.close();
			expect(await recordOf(store, EndpointLabels.Endpoint, "/kept", AccessQuery.all), "the route states whose reads it makes").toMatchObject({ reads: ROUTE_READS.proved });
		});

		it("runs a component's route under the call its delegation holds, refuses it where the component doesn't hold one, and records the component", async () => {
			server.addRoute("get", "/statuslists/:id", { ...P, component: STATUS_LIST }, (c) => c.json({ read: readingAt(), principal: inCall()?.principal }));
			expect(await (await server.app.request("/statuslists/1")).json()).toEqual({ read: Access.confidential, principal: "did:example:status-list" });
			expect(() => server.addRoute("get", "/components/status-list", P, (c) => c.text("read")), "a route under the components' targets").toThrow(
				reservedPathRefusal("/components/status-list"),
			);
			expect(() => server.addRoute("get", "/Components/status-list", P, (c) => c.text("read")), "in another letter case").toThrow(reservedPathRefusal("/Components/status-list"));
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

		it("reads a body past the smaller limit only where the proof in its headers verifies", async () => {
			const proves = "a proof that verifies";
			const guarded = serverOfTest(store, {
				calls: { largeBody: (c) => Promise.resolve(c.req.header(PRESENTED_AUTHORITY_HEADER) === proves ? undefined : c.text("the proof doesn't verify", 403)) },
			});
			let read = 0;
			guarded.addRoute("post", "/takes-large", P, async (c) => {
				read = (await c.req.text()).length;
				return c.text("taken");
			});
			const body = "x".repeat(UNPROVED_BODY_LIMIT_BYTES + 1);
			const send = async (proof: string, length: Record<string, string>) =>
				(await guarded.app.request("/takes-large", { method: "POST", headers: { [PRESENTED_AUTHORITY_HEADER]: proof, ...length }, body })).status;
			const stated = { "content-length": String(body.length) };
			expect([await send("another proof", stated), read], "a proof that doesn't verify").toEqual([403, 0]);
			expect([await send(proves, {}), read], "a body that doesn't state its length").toEqual([413, 0]);
			expect([await send(proves, stated), read]).toEqual([200, body.length]);
		});

		it("on any interface, serves a request addressed to a loopback name in development or to a named origin's host, and refuses a name that rebinds to the machine", async () => {
			const port = await freePort();
			const named = serverOfTest(store, { serving: { origins: [NAMED] } });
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
				const named = serverOfTest(store, { serving: { origins: [NAMED] } });
				named.addRoute("get", "/here", P, (c) => c.text("here"));
				const addressedTo = async (host: string) => (await named.app.request(`http://${host}/here`)).status;
				expect([await addressedTo("example.org"), await addressedTo("localhost:8123")]).toEqual([200, 421]);
			} finally {
				vi.unstubAllEnvs();
			}
		});
	});

	describe("a folder it serves", () => {
		it("is refused without the path it mounts at", () => {
			expect(() => server.addFolder(tmpdir(), "", P)).toThrow(MOUNT_AT_REQUIRED);
		});

		it("records a folder it serves as an Endpoint with its purpose, as a route is, and refuses one without a purpose", async () => {
			server.addFolder(tmpdir(), "/files", { description: "files a test serves" });
			await new Promise((r) => setTimeout(r, 0)); // the mount's persist is fire-and-forget
			expect(await recordOf(store, EndpointLabels.Endpoint, "/files", AccessQuery.all)).toMatchObject({ method: "GET", description: "files a test serves" });
			expect(() => server.addFolder(tmpdir(), "/unstated", { description: "" })).toThrow(PURPOSE_DESCRIPTION_REQUIRED);
		});

		it("serves a file it holds, and none that a link in it leads out to", async () => {
			const [folder, beside] = [testTempDir("served-"), testTempDir("beside-")];
			for (const file of [join(folder, "a page.html"), join(beside, "kept.txt")]) writeFileSync(file, "a page");
			symlinkSync(beside, join(folder, "link"));
			server.addFolder(folder, "/files", P);
			expect(await (await server.app.request("/files/a%20page.html")).text()).toBe("a page");
			for (const name of ["link/kept.txt", "absent.txt"]) expect((await server.app.request(`/files/${name}`)).status, name).toBe(404);
		});

		it("serves the file a name leads to once the folder's gates have passed the request, and none outside the folder that it leads to by then", async () => {
			const [folder, beside] = [testTempDir("served-"), testTempDir("beside-")];
			for (const file of [join(folder, "page.html"), join(beside, "kept.txt")]) writeFileSync(file, "a page");
			server.addFolder(folder, "/files", P, async (_c, next) => {
				rmSync(join(folder, "page.html"));
				symlinkSync(join(beside, "kept.txt"), join(folder, "page.html"));
				await next();
			});
			expect((await server.app.request("/files/page.html")).status).toBe(404);
		});

		it("gates the files a folder at the root holds, and passes a request for a route beside it to that route", async () => {
			const base = testTempDir("rooted-");
			writeFileSync(join(base, "page.html"), "a page");
			const rooted = serverOfTest(store);
			rooted.addFolder(base, "/", P, (c) => Promise.resolve(c.text("held back", 403)));
			rooted.addRoute("get", "/beside", P, (c) => c.text("beside"));
			expect((await rooted.app.request("/page.html")).status, "a file the folder holds").toBe(403);
			expect(await (await rooted.app.request("/beside")).text(), "a route mounted after the folder").toBe("beside");
		});

		it("serves a request for a folder only once the folder's gates pass it", async () => {
			server.addFolder(tmpdir(), "/held", { description: "files a gate holds" }, (c) => Promise.resolve(c.text("held back", 403)));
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
		const server = serverOfTest(new QuadStore(newStoreChain()), { serving: { origins: [SITE], admitted: basicAuthUsers(ADMITTED) } });
		server.addRoute("get", "/held", { description: "a route every feature might add" }, (c) => c.text("held"));
		return server.app;
	};

	it("refuses a request that doesn't sign in 401, on every route, before the route reads it", async () => {
		expect((await serving().request("/held")).status).toBe(401);
		expect((await serving().request("/a-route-a-later-feature-adds")).status).toBe(401);
		expect((await serving().request("/held", { headers: signIn("reader:another-password") })).status).toBe(401);
	});

	it("states whether the server can serve to a supervisor that doesn't sign in, at that address alone", async () => {
		const server = serverOfTest(new QuadStore(newStoreChain()), { serving: { origins: [SITE], admitted: basicAuthUsers(ADMITTED) } });
		server.addRoute("get", HEALTH_ROUTE, { description: "whether the server can serve" }, (c) => c.text("it can"));
		expect(await (await server.app.request(HEALTH_ROUTE)).text()).toBe("it can");
		for (const other of [`${HEALTH_ROUTE}/held`, `/held${HEALTH_ROUTE}`]) expect((await server.app.request(other)).status, other).toBe(401);
	});

	it("serves a request that signs in", async () => {
		expect(await (await serving().request("/held", { headers: signIn(ADMITTED) })).text()).toBe("held");
	});

	it("still requires a sign-in after a feature's routes are cleared, since the next feature's routes are as held", async () => {
		const server = serverOfTest(new QuadStore(newStoreChain()), { serving: { admitted: basicAuthUsers(ADMITTED) } });
		server.clearMounted();
		expect((await server.app.request("/held")).status).toBe(401);
	});

	it("passes the check that an address requires every visitor to sign in, which an open server fails with what to change", async () => {
		const asking = serving();
		expect(await signInRequired("https://site.test/held", (at) => Promise.resolve(asking.request(at)))).toEqual(OK);
		const open = serverOfTest(new QuadStore(newStoreChain()), { serving: { origins: [SITE] } });
		open.addRoute("get", "/held", { description: "a route anyone reaches" }, (c) => c.text("held"));
		expect(await signInRequired("https://site.test/held", (at) => Promise.resolve(open.app.request(at)))).toEqual(
			actionRefuted("https://site.test/held returned 200 without a sign-in; it must return 401. Put basic auth on its proxy, or set the web server's BASIC_AUTH option."),
		);
		expect(await signInRequired("https://site.test/held", () => Promise.reject(new Error("getaddrinfo ENOTFOUND site.test")))).toEqual(
			actionUnresponsive(
				"Couldn't check that https://site.test/held requires visitors to sign in: getaddrinfo ENOTFOUND site.test. Check the address and that its proxy is running.",
			),
		);
	});

	it("names people by user:password entries, and refuses an entry that isn't one without repeating it", () => {
		expect(basicAuthUsers("reader:one,writer:two:with-a-colon")).toEqual([
			{ username: "reader", password: "one" },
			{ username: "writer", password: "two:with-a-colon" },
		]);
		expect(() => basicAuthUsers("reader:one,a-secret-without-a-user")).toThrow(malformedBasicAuthEntry(2));
	});
});

describe("global middleware order across every mounting method", () => {
	const ADMITTED = "reader:a-password-for-this-test";
	const ORIGIN = "https://example.org";
	const authHeader = { authorization: `Basic ${Buffer.from(ADMITTED).toString("base64")}` };

	/** Mounts one route through every mounting method on `IWebServer` and returns their request paths and methods. */
	function mountEveryWay(baseDir: string, serving: Partial<TServing>) {
		mkdirSync(join(baseDir, "static"), { recursive: true });
		writeFileSync(join(baseDir, "static", "page.txt"), "static");
		const store = storeDeclaring({ [EndpointLabels.Endpoint]: { id: "url" } }, TEST_LEVELS);
		const server = serverOfTest(store, { serving });
		server.addRoute("post", "/by-route", P, (c) => c.text("ok"));
		server.addRouteIfAbsent("post", "/by-route-if-absent", P, (c) => c.text("ok"));
		server.addAll("/by-all", P, (c) => c.text("ok"));
		server.addFolder(join(baseDir, "static"), "/by-static", P);
		const mounted = [
			{ method: "POST", path: "/by-route" },
			{ method: "POST", path: "/by-route-if-absent" },
			{ method: "POST", path: "/by-all" },
			{ method: "GET", path: "/by-all/sub" },
			{ method: "GET", path: "/by-static/page.txt" },
		] as const;
		return { server, mounted };
	}

	it("enforces host admission and unproved and proved body limits on every mounted route", async () => {
		const { server, mounted } = mountEveryWay(testTempDir("mw-order-"), { origins: [ORIGIN] });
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
		const { server, mounted } = mountEveryWay(testTempDir("mw-auth-"), { origins: [ORIGIN], admitted: basicAuthUsers(ADMITTED) });
		for (const { method, path } of mounted) {
			const unauthenticated = await server.app.request(`${ORIGIN}${path}`, { method });
			expect(unauthenticated.status, `${method} ${path} unauthenticated`).toBe(401);
			const authenticated = await server.app.request(`${ORIGIN}${path}`, { method, headers: authHeader });
			expect(authenticated.status, `${method} ${path} authenticated`).toBe(200);
		}
	});
});
