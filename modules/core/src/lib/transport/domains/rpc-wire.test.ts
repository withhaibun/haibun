/**
 * Tests the RPC wire: the call that HostCalls builds, a host's parse of a call, and the protocol version. HostCalls
 * builds the call to a host's `/rpc` for every caller. The call holds its URL under the host's base, its envelope, and
 * the headers that `prove` computes over the request as it is sent. Those headers include the request's `host`. A call
 * that doesn't carry a proof is sent with those headers unchanged.
 */
import { VERDICT } from "../../domains/protocol.js";
import { describe, expect, it } from "vitest";
import {
	newActualityId,
	parseRpcRequest,
	provesNothing,
	RELOAD,
	actualityRefusal,
	RefusedCall,
	refusalCarried,
	streamRefusal,
	refusalSaid,
	authorityFailed,
	RPC_PROTOCOL,
	protocolRefusal,
	HandshakeSchema,
	RpcRefusalSchema,
	rpcRequestSchema,
	ActualityIdSchema,
	callFailed,
	rpcRefusalSaid,
	OPEN_DECLARATION,
	ACTION_BEGIN,
	REMEDY,
	remedySaid,
	RemedySchema,
	actualityUnstated,
	CLIENT_OLDER_THAN_INSTANCE,
	INSTANCE_OLDER_THAN_CLIENT,
	protocolMismatchSaid,
	type TRpcRefusal,
	unexplainedRemedy,
	UPDATE_INSTANCE,
} from "./rpc-wire.js";
import { instructed } from "../../domains/refusal-terms.js";
import { SEQ_PATH_LABEL } from "../../domains/resources.js";
import { individualRemedy, REF_DENOTES, unheldRefusal } from "../../domains/references.js";
import type { TProveRequest } from "../ports.js";
import { CALL_TIMEOUT_MS, fromThisProcess, handshakeAt, holdSignIn, HostCalls, releaseSignIn } from "../adapters/rpc-call.js";
import { createHash } from "node:crypto";
import * as z from "zod";
import { wireJsonSchemas } from "../../records/domains/stored-shapes.js";
import { hostHandshake, rpcAnswer } from "../../test/rpc-answer.js";

const BASE = "http://site.test:8123/instance/";
const METHOD = "Stepper-act";
const ACTUALITY = newActualityId();
const host = new HostCalls(BASE, ACTUALITY, fromThisProcess);

describe("a call to a host's rpc", () => {
	it("is addressed under the host's base, carries its envelope, and is sent with the proof headers computed over it", async () => {
		const proven: Parameters<TProveRequest>[0][] = [];
		const prove: TProveRequest = (request) => (proven.push(request), Promise.resolve({ ...request.headers, proof: "signed" }));
		const call = await host.built({ id: "call-1", method: METHOD, params: { what: 1 }, under: [0, 1] }, prove);
		expect(call.url).toBe(`${BASE}rpc/${METHOD}`);
		expect(JSON.parse(call.init.body)).toEqual({ jsonrpc: "2.0", id: "call-1", actualityId: ACTUALITY, method: METHOD, params: { what: 1 }, under: [0, 1] });
		expect(proven, "the proof covers the request as it is sent, including its host").toEqual([
			{ url: call.url, method: "POST", headers: { "content-type": "application/json", host: "site.test:8123" }, body: call.init.body },
		]);
		expect(call.init.headers).toEqual({ "content-type": "application/json", host: "site.test:8123", proof: "signed" });
	});

	it("is sent with its headers unchanged where it doesn't carry a proof", async () => {
		const call = await host.built({ id: "call-2", method: METHOD, params: {} }, provesNothing);
		expect(call.init.headers).toEqual({ "content-type": "application/json", host: "site.test:8123" });
	});

	it("carries the sign-in this process holds for the host outside its proof until the process releases it", async () => {
		const proven: Parameters<TProveRequest>[0][] = [];
		const prove: TProveRequest = (request) => (proven.push(request), Promise.resolve({ ...request.headers, proof: "signed" }));
		holdSignIn(BASE, { username: "reader", password: "a password" });
		const signedIn = await host.built({ id: "call-3", method: METHOD, params: {} }, prove);
		releaseSignIn(BASE);
		expect(proven[0]?.headers, "the proof covers the call and doesn't cover the sign-in").toEqual({ "content-type": "application/json", host: "site.test:8123" });
		expect(signedIn.init.headers).toEqual({ "content-type": "application/json", host: "site.test:8123", proof: "signed", authorization: `Basic ${btoa("reader:a password")}` });
		expect(
			(await new HostCalls("http://elsewhere.test", ACTUALITY, fromThisProcess).built({ id: "call-4", method: METHOD, params: {} }, provesNothing)).init.headers,
			"a call to another host doesn't carry the sign-in",
		).not.toHaveProperty("authorization");
		expect(
			(await host.built({ id: "call-5", method: METHOD, params: {} }, provesNothing)).init.headers,
			"a call to this host doesn't carry the sign-in after its release",
		).not.toHaveProperty("authorization");
	});
});

describe("a call a host parses", () => {
	const held = newActualityId();
	const refusal = (raw: Record<string, unknown>) => {
		const parsed = parseRpcRequest({ jsonrpc: "2.0", id: "call", method: METHOD, params: {}, ...raw }, held);
		return parsed.success ? undefined : parsed.refusal;
	};

	it("is parsed where it states the actuality the host holds, and states no version", () => {
		expect(refusal({ actualityId: held })).toBeUndefined();
	});

	it("is parsed as the handshake without a version or an actuality", () => {
		expect(refusal({ method: ACTION_BEGIN })).toBeUndefined();
	});

	it("is refused where it states another actuality, with a remedy that reads the host's actuality", () => {
		const other = newActualityId();
		const refused = refusal({ actualityId: other });
		const expected = actualityRefusal(other, held);
		expect(refused?.error).toContain(expected?.error);
		expect(refused?.remedy).toEqual(RELOAD.actuality);
	});

	it("is refused where it doesn't state an actuality, with the handshake as its remedy", () => {
		expect(refusal({})?.remedy, "a call at this version that doesn't state an actuality is refused with the handshake as its remedy").toEqual({
			do: REMEDY.call,
			step: ACTION_BEGIN,
		});
		expect(refusal({})?.error).toBe(actualityUnstated.error);
	});

	it("is refused for another reason, with the correction of its fields as the remedy, where it states the actuality the host holds", () => {
		expect(refusal({ actualityId: held, params: "not an object" })?.remedy.do).toBe(REMEDY.instruct);
	});

	it("reads the refusal a refused call's stream ends with, and none from a stream the host ended with a reason alone", () => {
		const unheld = unheldRefusal({ label: "Note", id: "removed" });
		const refused = { ...unheld, error: refusalSaid(unheld.refused, unheld.remedy), verdict: VERDICT.unknown };
		expect(streamRefusal(refused)).toEqual(refused);
		expect(streamRefusal({ error: "the host is stopping" }), "a reason alone states no verdict, so it isn't a call's refusal").toBeUndefined();
	});

	it("states each remedy in words where a place can't offer it as a control, and carries a step's remedy in a failed call", () => {
		const drain = { do: "request", action: "Pool:drain" } as const;
		expect(rpcRefusalSaid({ error: "refused", remedy: drain, verdict: VERDICT.refuted })).toBe(`refused (${remedySaid(drain)})`);
		const letter = { do: "open", ref: { kind: "domain", target: { domain: "Letter" } } } as const;
		expect(rpcRefusalSaid({ error: "not held", remedy: letter, verdict: VERDICT.refuted })).toBe(`not held (${remedySaid(letter)})`);
		const heatOven = { persistedAs: "Action", id: "heat-oven" };
		expect(remedySaid(individualRemedy(heatOven)), "an individual's remedy names its type and id").toBe(
			remedySaid({ do: "open", ref: { kind: REF_DENOTES.individual, target: heatOven } }),
		);
		expect(RemedySchema.safeParse({ do: "open", ref: { kind: "domain", target: { persistedAs: "Action" } } }).success, "a type's reference that doesn't name its domain").toBe(
			false,
		);
		const source = { package: "@haibun/e2e-tests", path: "policy-refusals/ring.feature", line: 6, href: "https://example.org/blob/main/policy-refusals/ring.feature#L6" };
		expect(rpcRefusalSaid({ error: "Waypoint cycle", remedy: { do: OPEN_DECLARATION, source }, verdict: VERDICT.refuted }), "a declaration's remedy states its source link").toBe(
			`Waypoint cycle (${remedySaid({ do: OPEN_DECLARATION, source })})`,
		);
		expect(callFailed("Pool-get", "not held", { do: "request", action: "Pool:get" })).toEqual({
			error: "Pool-get: not held",
			remedy: { do: "request", action: "Pool:get" },
			verdict: VERDICT.unknown,
		});
		expect(unexplainedRemedy("Pool-get", undefined), "a failure that recorded no step leads to another call of it").toEqual({ do: REMEDY.again, step: "Pool-get" });
		expect(unexplainedRemedy("Pool-get", "f.0.1"), "a recorded one leads to the step's record").toEqual(individualRemedy({ persistedAs: SEQ_PATH_LABEL, id: "f.0.1" }));
		expect(remedySaid(instructed("open the page over https")), "an instruction states itself").toBe("open the page over https");
	});

	it("doesn't parse a failure or a refusal that states no remedy, so a caller is always told what resolves one", () => {
		expect(RpcRefusalSchema.safeParse({ error: "Pool-get: not held", verdict: VERDICT.unknown }).success).toBe(false);
		// @ts-expect-error a failed call states its remedy
		const without: TRpcRefusal = { error: "Pool-get: not held", verdict: VERDICT.unknown };
		expect(without).toBeDefined();
	});

	it("carries its refusal when thrown, and its message includes the remedy as text", () => {
		const refused = new RefusedCall({ error: "refused", remedy: { do: "sign-in", at: "https://site.example" }, verdict: VERDICT.refuted });
		expect(refused.refusal.remedy).toEqual({ do: "sign-in", at: "https://site.example" });
		expect(refused.message).toBe(`refused (${remedySaid({ do: "sign-in", at: "https://site.example" })})`);
		expect(refusalCarried(refused), "matched by its name, so another bundle's copy of the class matches too").toEqual(refused.refusal);
		expect(refusalCarried(new Error("refused")), "a failure that isn't a refused call doesn't carry one").toBeUndefined();
		expect(authorityFailed({ error: "revoked", remedy: RELOAD.authority, verdict: VERDICT.refuted })).toBe(true);
		expect(authorityFailed(refused.refusal)).toBe(false);
	});
});

/** The JSON-RPC 2.0 response and stream chunk a host sends, which the wire's shape holds beside the call it parses. */
const RpcResponseSchema = z.object({ jsonrpc: z.literal("2.0"), id: z.string(), result: z.unknown().optional(), error: z.string().optional() });
const RpcStreamSchema = z.object({ jsonrpc: z.literal("2.0"), id: z.string(), stream: z.literal(true), data: z.unknown() });

/** The wire's shape at each protocol version. A change to the fields of a call, a response, a stream chunk, a refusal or
 *  the handshake response requires a higher RPC_PROTOCOL. Record the new shape here under the new version. */
const WIRE_AT: Record<number, string> = {
	1: "8779e89c5a24b9f7",
	2: "f60f4cdcf2dc2f1f",
	3: "b95945aa161ad49b",
	4: "8f3f6bf3f612ea57",
	5: "2734b32c629e02db",
	6: "b7deb6ae3be169bd",
	7: "4b1867015f8118eb",
	8: "b9e29fcbc7b4bb35",
	9: "df06ed11e45edf8f",
	10: "401455ac8faf5593",
	11: "ea7723197e23d4bb",
	12: "4adb9d95ea71cf47",
	13: "054297ceda0b8e70",
	14: "dbe7096c11d2da93",
	15: "b1c6c1394b762252",
	16: "3ee707138e8c3379",
	17: "40404b829abd92c4",
	18: "7f4ea9f47405ec84",
	19: "5b9dd1e1ac3b6a0b",
	20: "29676e0da4bcc4fc",
	21: "67d53cd93f93c2e6",
	22: "35fda7a3a566b058",
	23: "c0ef2c5cb427e057",
	24: "bd7386a17cdb5fe8",
	25: "6f5a949424297b71",
	26: "daed4a10fa6e796b",
	27: "d8233300f78e1be8",
	28: "2b8eea581037817a",
	29: "e486794f430797a7",
	30: "8abde071221483ef",
	31: "ccc4e00c2c7eded0",
	32: "375b55baeefd8b7e",
	33: "21aba1530cf0f61d",
	34: "af29d58b937c7062",
	35: "c9f6ed0c0e7c5d4c",
	36: "b15ebd29ab92248f",
	37: "678a0550c9c35fdc",
	38: "c82af543e4f4c482",
	39: "9ab9e1fa9edf7d49",
	40: "e6a7bdf5fab3683e",
	41: "68726e13b79034dd",
	42: "8deacc57efafbf2f",
	43: "d984c9c77ca278d7",
	44: "e0670f9d2cf201de",
	45: "b6e9b4f1d74be647",
	46: "8a56dc9e8d4e705f",
	47: "c58c4a83d58f518c",
	48: "703ff4b180b32b9f",
	49: "bd7496d93c35c29c",
	50: "8937e5e6d62bf834",
	51: "a4b295e4c6e5deea",
	52: "1ac476269f3fcaf4",
	53: "67c5e5cabe4ec0c0",
	54: "dc6a01b4e824fe69",
	55: "672a510d772d4751",
	56: "659d7840c4f9a0ea",
	57: "7905eb7a970bad9e",
	58: "6482a2e354a4ae0b",
	59: "e38a7e56238f5e9d",
	60: "f0080cba0ed96f62",
	61: "8783cde2a8da5ba9",
	63: "eaf63c9f64bed0c1",
	64: "749af3973f989e34",
	65: "2387adb545c5733f",
	66: "0f05fa8da01b09dc",
	67: "84fec33a570cd9a7",
	68: "b968dd0bd209c846",
	69: "283867281fff62f6",
};
const wireShape = (): string =>
	createHash("sha256")
		.update(JSON.stringify(Object.values(wireJsonSchemas({ call: rpcRequestSchema(ActualityIdSchema), HandshakeSchema, RpcRefusalSchema, RpcResponseSchema, RpcStreamSchema }))))
		.digest("hex")
		.slice(0, 16);

describe("the RPC protocol", () => {
	it("has the wire shape recorded for its version", () => {
		expect(wireShape(), "the wire's shape changed: raise RPC_PROTOCOL and record the new shape under the new version").toBe(WIRE_AT[RPC_PROTOCOL]);
	});

	it("states which of a client and an instance is older, and offers a reload to an older client", () => {
		expect(protocolRefusal(RPC_PROTOCOL, RPC_PROTOCOL)).toBeUndefined();
		expect(protocolRefusal(undefined, 2)).toEqual({ error: protocolMismatchSaid(CLIENT_OLDER_THAN_INSTANCE, undefined, 2), remedy: RELOAD.client, verdict: VERDICT.unknown });
		expect(protocolRefusal(2, 1)).toEqual({ error: protocolMismatchSaid(INSTANCE_OLDER_THAN_CLIENT, 2, 1), remedy: UPDATE_INSTANCE, verdict: VERDICT.unknown });
	});

	it("refuses a handshake response from an instance at another version", async () => {
		const answering =
			(protocol: unknown): typeof fetch =>
			() =>
				Promise.resolve(rpcAnswer({ ...hostHandshake(0, "did:site:0"), protocol }, 200));
		await expect(handshakeAt(BASE, answering(RPC_PROTOCOL - 1), CALL_TIMEOUT_MS)).rejects.toThrow(protocolRefusal(RPC_PROTOCOL, RPC_PROTOCOL - 1)?.error);
		await expect(handshakeAt(BASE, answering(undefined), CALL_TIMEOUT_MS)).rejects.toThrow(protocolRefusal(RPC_PROTOCOL, undefined)?.error);
		expect((await handshakeAt(BASE, answering(RPC_PROTOCOL), CALL_TIMEOUT_MS)).protocol).toBe(RPC_PROTOCOL);
	});
});
