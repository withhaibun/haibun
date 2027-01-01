/**
 * The event stream's writes to a follower: each is awaited, a follower that reads late but within the count of writes in
 * flight is kept and receives every event, and a follower that stops reading past the count is ended (CP7R4).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ACTUALITY_HEADER, RpcRefusalSchema, SSE_ROUTE } from "@haibun/core/lib/rpc-wire.js";
import { FOLLOWS_THE_RUN, readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { LogEvent } from "@haibun/core/lib/domains/protocol.js";
import { eventHubOfTest, getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { storeDeclaring } from "@haibun/core/lib/test/declared-types.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { EndpointLabels } from "../domains/web-server.js";
import type { TCapabilityVerifier } from "../ports.js";
import type { ServerHono } from "../adapters/server-hono.js";
import { serverOfTest } from "../test/server-of-test.js";
import { SSETransport } from "./event-stream.js";
import { serveMcp } from "./mcp.js";
import { StepRegistry } from "@haibun/core/lib/step-registry.js";
import { RECORDS_PATH } from "@haibun/core/lib/domains/resource-identity.js";
import { callFailed } from "@haibun/core/lib/transport/domains/rpc-wire.js";

/** The path the MCP endpoint is served at in these tests. */
const MCP_PATH = "/mcp";
/** The writes a follower may hold in flight in these tests. */
const WRITES_IN_FLIGHT = 4;
/** How long a test lets the stream's writes settle while its follower doesn't read. */
const SETTLE_MS = 50;

/** A verifier that allows every request to follow at the unrestricted level. */
const following: TCapabilityVerifier = {
	authorityOf: () => Promise.resolve({ allowedAction: [FOLLOWS_THE_RUN], held: [FOLLOWS_THE_RUN] }),
	allowing: () => Promise.resolve({ allowedAction: [FOLLOWS_THE_RUN], held: [FOLLOWS_THE_RUN] }),
	delegateOf: () => undefined,
	endWhenLapsed: () => undefined,
};

/** A span in which the stream writes the events sent before a follower reads, which stands for a follower that reads late. */
const settled = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
/** A log event named `id`, at `accessLevel`. */
const eventAt = (id: string, accessLevel: string) => LogEvent.parse({ id, timestamp: Date.now(), kind: "log", level: "info", message: id, accessLevel });
const eventOf = (id: string) => eventAt(id, Access.unrestricted);

/** Reads `count` messages from a stream's reader, or fewer where the stream ends first, and returns each event's id. */
async function idsRead(reader: ReadableStreamDefaultReader<Uint8Array>, count: number): Promise<{ ids: string[]; ended: boolean }> {
	const decoder = new TextDecoder();
	const ids: string[] = [];
	let held = "";
	while (ids.length < count) {
		const { value, done } = await reader.read();
		if (done) return { ids, ended: true };
		held += decoder.decode(value, { stream: true });
		const messages = held.split("\n\n");
		held = messages.pop() ?? "";
		for (const message of messages) {
			const data = message.split("\n").find((line) => line.startsWith("data: "));
			if (data) ids.push((JSON.parse(data.slice("data: ".length)) as { event: { id: string } }).event.id);
		}
	}
	return { ids, ended: false };
}

describe("the event stream's followers", () => {
	let world: TWorld;
	let server: ServerHono;
	let transport: SSETransport;

	beforeEach(() => {
		world = getDefaultWorld();
		const store = storeDeclaring({ [EndpointLabels.Endpoint]: { id: "url" } });
		server = serverOfTest(store);
		transport = new SSETransport({ webserver: server, eventLogger: eventHubOfTest(), runtime: world.runtime, verifier: following, writesInFlight: WRITES_IN_FLIGHT });
	});
	afterEach(() => server.close());

	const follow = async () => {
		const res = await server.app.request(SSE_ROUTE, { headers: { [ACTUALITY_HEADER]: world.runtime.actualityId } });
		expect(res.status).toBe(200);
		if (!res.body) throw new Error("the stream's response doesn't carry a body");
		return res.body.getReader();
	};

	it("opens a follower's stream at once, before actuality sends an event", async () => {
		const reader = await follow();
		const first = await Promise.race([reader.read(), settled().then(() => undefined)]);
		expect(first?.done, "the stream sends its first bytes without an event").toBe(false);
		await reader.cancel();
	});

	it("keeps a follower that reads late, within the count of writes in flight, and sends it every event in order", async () => {
		const reader = await follow();
		const sent = Array.from({ length: WRITES_IN_FLIGHT }, (_, at) => `late-${at}`);
		for (const id of sent) transport.sendEvent(eventOf(id));
		await settled();
		expect(await idsRead(reader, sent.length)).toEqual({ ids: sent, ended: false });
		transport.sendEvent(eventOf("after"));
		expect(await idsRead(reader, 1), "the follower that read late is still followed").toEqual({ ids: ["after"], ended: false });
		await reader.cancel();
	});

	it("ends a follower that stops reading past the count of writes in flight", async () => {
		const reader = await follow();
		const sent = Array.from({ length: WRITES_IN_FLIGHT * 4 }, (_, at) => `unread-${at}`);
		for (const id of sent) transport.sendEvent(eventOf(id));
		await settled();
		const read = await idsRead(reader, sent.length);
		expect(read.ended, "the stream ended the follower").toBe(true);
		expect(read.ids.length).toBeLessThan(sent.length);
		expect(read.ids).toEqual(sent.slice(0, read.ids.length));
	});
});

describe("a follower confined to an audience", () => {
	it("receives the unrestricted and disclosed events alone, since an event doesn't state the audience of its record", async () => {
		const world = getDefaultWorld();
		const store = storeDeclaring({ [EndpointLabels.Endpoint]: { id: "url" } });
		const server = serverOfTest(store);
		const confined = { allowedAction: [FOLLOWS_THE_RUN], held: [FOLLOWS_THE_RUN, readAction(Access.confidential)], audience: "https://a.example/actors/circle" };
		const verifier: TCapabilityVerifier = { ...following, allowing: () => Promise.resolve(confined) };
		const transport = new SSETransport({ webserver: server, eventLogger: eventHubOfTest(), runtime: world.runtime, verifier, writesInFlight: WRITES_IN_FLIGHT });
		const res = await server.app.request(SSE_ROUTE, { headers: { [ACTUALITY_HEADER]: world.runtime.actualityId } });
		if (!res.body) throw new Error("the stream's response doesn't carry a body");
		const reader = res.body.getReader();
		transport.sendEvent(eventAt(Access.confidential, Access.confidential));
		transport.sendEvent(eventAt(Access.disclosed, Access.disclosed));
		transport.sendEvent(eventOf(Access.unrestricted));
		expect(await idsRead(reader, 2)).toEqual({ ids: [Access.disclosed, Access.unrestricted], ended: false });
		await reader.cancel();
		await server.close();
	});
});

describe("the calls served under a scoped path", () => {
	const GROUP = "/federation/actors/:slug";
	let server: ServerHono;
	let transport: SSETransport;
	const dispatched: { url: string | undefined; params: unknown; audience?: string }[] = [];

	beforeEach(() => {
		const world = getDefaultWorld();
		const store = storeDeclaring({ [EndpointLabels.Endpoint]: { id: "url" } });
		server = serverOfTest(store);
		transport = new SSETransport({ webserver: server, eventLogger: eventHubOfTest(), runtime: world.runtime, verifier: following, writesInFlight: WRITES_IN_FLIGHT });
		dispatched.length = 0;
		transport.onMessage(
			(data, request, audience) => (
				dispatched.push({ url: request?.url, params: (data as { params: unknown }).params, ...(audience === undefined ? {} : { audience }) }), { ok: true }
			),
		);
		const refusalOf = (method: string, group: unknown, slug: string | undefined) =>
			callFailed(method, `the call names ${String(group)}, and its path names ${slug}`, { do: "request", action: "Group:other" });
		transport.scopedCalls(
			GROUP,
			{ description: "a group's calls" },
			{
				guard: ({ method, params, path }) => Promise.resolve(params.group === path.slug ? undefined : refusalOf(method, params.group, path.slug)),
				audience: (path) => `https://a.example/actors/${path.slug}`,
			},
		);
	});
	afterEach(() => server.close());

	const call = (slug: string, group: string) =>
		server.app.request(`/federation/actors/${slug}/rpc/GroupStepper-post`, { method: "POST", body: JSON.stringify({ method: "GroupStepper-post", params: { group } }) });

	it("dispatches a call its guard serves, at the scoped address within the audience its path names, and refuses one whose arguments name another resource", async () => {
		expect((await call("circle", "circle")).status).toBe(200);
		expect(dispatched).toEqual([
			{ url: expect.stringContaining("/federation/actors/circle/rpc/GroupStepper-post"), params: { group: "circle" }, audience: "https://a.example/actors/circle" },
		]);
		const refused = await call("circle", "elsewhere");
		expect(refused.status).toBe(403);
		expect(await refused.json()).toMatchObject({ error: "GroupStepper-post: the call names elsewhere, and its path names circle", remedy: { do: "request" } });
		expect(dispatched, "a refused call isn't dispatched").toHaveLength(1);
	});

	// A capability narrowed to a record's address is invoked at or under that address, so a call and the MCP endpoint are served below it, and the routes above them still serve.
	it("dispatches a call below a record's address as it does at the first route, and serves the MCP endpoint at both", async () => {
		serveMcp({
			world: getDefaultWorld(),
			steppers: [],
			registry: () => new StepRegistry([], getDefaultWorld()),
			webserver: server,
			verifier: following,
			path: MCP_PATH,
			version: "0",
		});
		const body = JSON.stringify({ method: "GroupStepper-post", params: { group: "circle" } });
		for (const under of ["", `${RECORDS_PATH}note/n1`]) {
			expect((await server.app.request(`${under}/rpc/GroupStepper-post`, { method: "POST", body })).status, `a call at ${under}/rpc`).toBe(200);
			expect((await server.app.request(`${under}${MCP_PATH}`, { method: "OPTIONS" })).status, `the MCP endpoint at ${under}${MCP_PATH}`).toBe(204);
		}
		expect(
			dispatched.map(({ audience }) => audience),
			"the path of a record names no audience",
		).toEqual([undefined, undefined]);
	});

	it("states a remedy in each refusal it makes itself, before or after the call is dispatched", async () => {
		const sent = (body: string) => server.app.request("/rpc/GroupStepper-post", { method: "POST", body });
		const post = JSON.stringify({ method: "GroupStepper-post", params: {} });
		const notJson = await sent("not JSON");
		const otherMethod = await sent(JSON.stringify({ method: "GroupStepper-leave", params: {} }));
		transport.detach();
		const closing = await sent(post);
		// A bigint is a value JSON doesn't serialize, as a text past the engine's limit is.
		transport.onMessage(() => Promise.resolve({ length: 1n }));
		const tooLarge = await sent(post);
		const unfollowed = await server.app.request(SSE_ROUTE);
		const refusals = [notJson, otherMethod, closing, tooLarge, unfollowed];
		expect(refusals.map(({ status }) => status)).toEqual([400, 400, 503, 413, 400]);
		for (const refusal of refusals) expect(RpcRefusalSchema.safeParse(await refusal.json()).error).toBeUndefined();
	});

	it("refuses a call whose body names another method than its path, so a guard and a proof hold the method dispatched", async () => {
		const body = JSON.stringify({ method: "GroupStepper-post", params: { group: "circle" } });
		const swapped = await server.app.request("/federation/actors/circle/rpc/action.begin", { method: "POST", body });
		expect(swapped.status).toBe(400);
		expect((await swapped.json()).error).toContain("calls GroupStepper-post");
		expect(dispatched, "the swapped call isn't dispatched").toEqual([]);
	});
});
