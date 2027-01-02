/** What the reader of a request reads at a route that serves records: what the request's proof states, and the unrestricted records. */
import { OPEN_SERVING } from "../test/server-of-test.js";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { stubVerifier } from "@haibun/core/lib/test/fake-authority.js";
import { actualityClock } from "@haibun/core/lib/actuality/root.js";
import { SessionAuthority } from "@haibun/core/lib/pipelines/session-authority.js";
import { AUTHORITY_KEY } from "@haibun/core/lib/domains/session-authority.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { inCall, readingAt, runInCall, type TCallContext } from "@haibun/core/lib/domains/capability-context.js";
import { callRefused, REFUSED_INVOCATION, requestRemedy } from "@haibun/core/lib/rpc-wire.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal-terms.js";
import type { TVerdict } from "@haibun/core/lib/domains/authority-types.js";
import { authorityFailedVerification } from "./capability-verifier.js";
import { calledRead, provedRead } from "./proved-read.js";

const READER = "did:key:zReader";
const CIRCLE = "https://site.test/federation/actors/circle";
const AT = "https://site.test/records/note/a";
const PUBLIC = readAction(Access.unrestricted);
const PRIVATE = readAction(Access.confidential);

/** What a call a request is served in reads and states: its level, its reader, the audience it reads within, and whether it leaves a record. */
type TReads = { level: string | undefined; held: string | string[]; principal?: string; audience?: string; unrecorded: boolean | undefined };

/** Returns what the reader of a request with `headers` reads, where the request's proof has `verdict`, or the refusing response. */
async function readsOf(headers: Record<string, string>, verdict: TVerdict, allowedWithoutDelegation: string[] = [], calls = provedRead): Promise<TReads | Response> {
	const { runtime } = getDefaultWorld();
	const authority = new SessionAuthority(actualityClock());
	authority.registerVerifier(stubVerifier({ verify: () => Promise.resolve(verdict) }));
	let call: TCallContext | Response | undefined;
	const app = new Hono().get("/records/:type/:id", async (c) => {
		call = await calls(c, { ...runtime, keys: { ...runtime.keys, [AUTHORITY_KEY]: authority } }, { ...OPEN_SERVING, allowedWithoutDelegation });
		return call instanceof Response ? call : c.text("read");
	});
	const response = await app.request(AT, { headers });
	if (call === undefined || call instanceof Response) return response;
	return runInCall(call, () => {
		const { held = [], principal, readScope, unrecorded } = inCall() ?? {};
		return {
			level: readingAt(),
			held,
			...(principal === undefined ? {} : { principal }),
			...(readScope?.audience === undefined ? {} : { audience: readScope.audience }),
			unrecorded,
		};
	});
}

const NO_PROOF: TVerdict = { ok: false, error: "the test's request doesn't present a proof" };
const proof = (action: string) => ({ "capability-invocation": `zcap capability="urn:uuid:x",action="${action}"` });
const proves = (invoked: string, stated: { audience?: string } = {}): TVerdict => ({ ok: true, principal: READER, allowedAction: [invoked], invoked, ...stated });

describe("the call of a request's reader", () => {
	it("reads the unrestricted records where the request presents no proof, and leaves no record", async () => {
		expect(await readsOf({}, NO_PROOF)).toEqual({ level: Access.unrestricted, held: [PUBLIC], unrecorded: true });
	});

	it("reads what the deployment allows without a delegation, and the unrestricted records alone where another site sent the request", async () => {
		expect(await readsOf({}, NO_PROOF, [PRIVATE])).toMatchObject({ level: Access.confidential });
		expect(await readsOf({ "sec-fetch-site": "cross-site" }, NO_PROOF, [PRIVATE])).toEqual({ level: Access.unrestricted, held: [PUBLIC], unrecorded: true });
	});

	it("reads what the request's proof states, as whoever proved it and within the audience of its capability", async () => {
		expect(await readsOf(proof(PRIVATE), proves(PRIVATE))).toEqual({ level: Access.confidential, held: [PRIVATE, PUBLIC], principal: READER, unrecorded: true });
		expect(await readsOf(proof(PRIVATE), proves(PRIVATE, { audience: CIRCLE }))).toMatchObject({ level: Access.confidential, audience: CIRCLE });
	});

	it("reads the unrestricted records where the proof is of an action that isn't a read", async () => {
		expect(await readsOf(proof("Note:post"), proves("Note:post"))).toMatchObject({ level: Access.unrestricted, principal: READER });
	});

	it("holds, at a route that lists records, what the request states alone: nothing where the deployment allows nothing without a delegation", async () => {
		await expect(readsOf({}, NO_PROOF, [], calledRead)).rejects.toThrow(PUBLIC);
		expect(await readsOf({}, NO_PROOF, [PUBLIC], calledRead)).toEqual({ level: Access.unrestricted, held: [PUBLIC], unrecorded: true });
		expect(await readsOf(proof(PRIVATE), proves(PRIVATE), [], calledRead)).toMatchObject({ level: Access.confidential, held: [PRIVATE], principal: READER });
	});

	it("is refused where the proof doesn't verify, before anything is read", async () => {
		const refused = await readsOf(proof(PRIVATE), { ok: false, error: "the capability expired" });
		if (!(refused instanceof Response)) throw new Error("the request wasn't refused");
		expect(refused.status).toBe(REFUSED_INVOCATION);
		expect(await refused.json()).toMatchObject({ error: `${new URL(AT).pathname}: ${authorityFailedVerification("the capability expired")}` });
	});

	it("is refused with the cause and the remedy of a proof whose verifier states them", async () => {
		const stated = { refused: { cause: REFUSAL_CAUSE.lacksAction, action: PRIVATE }, remedy: requestRemedy(PRIVATE) } as const;
		const refused = await readsOf(proof(PRIVATE), { ok: false, error: "the key doesn't hold the read", ...stated });
		if (!(refused instanceof Response)) throw new Error("the request wasn't refused");
		expect(refused.status).toBe(REFUSED_INVOCATION);
		expect(await refused.json()).toEqual(callRefused(new URL(AT).pathname, stated.refused, stated.remedy));
	});
});
