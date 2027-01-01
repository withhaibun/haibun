/**
 * A call the client sends again after its own timeout reads the outcome of its first attempt, and a send that isn't that call's
 * reads nothing. A client states one call id in the bytes it sends and proves every send of that call anew, so a slow call reaches
 * the instance again under a proof its replay protection hasn't taken. The instance verifies each send in full, and only then reads
 * the outcome held under the verified caller's key, that call id and every other field the call stated. So a step's action runs once
 * for one call, and a captured proof, a proof carried over other parameters, another key's call of one id, and a send under a revoked
 * delegation each reach the step none.
 *
 * The stand-in authority here takes each proof once, as a deployment's replay table does, and holds each proof under the key its
 * request presents, so a case can state two callers whose sends carry one proof's bytes. The holding step states how many times its
 * action ran, and returns that count, so an outcome names the calls that reached the step and a refused send added none.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { capabilityAllows, readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { DOMAIN_DURATION, DOMAIN_LINK } from "@haibun/core/lib/domains/domains.js";
import { actionNotOK, actionOKWithProducts, errorDetail, getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { HOLDER_KIND } from "@haibun/core/lib/domains/caveats.js";
import { heldAuthority } from "@haibun/core/lib/domains/session-authority.js";
import {
	type IAuthorityVerifier,
	type TAuthorityEvidence,
	type TOutgoingRequest,
	type TRequestSigner,
	type TRestsOn,
	type TVerdict,
} from "@haibun/core/lib/domains/authority-types.js";
import { declaresTestDomains, TEST_DOMAIN } from "@haibun/core/lib/test/test-domains.js";
import { stubVerifier } from "@haibun/core/lib/test/fake-authority.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { DEF_PROTO_OPTIONS, freePort, passWithDefaults } from "@haibun/core/lib/test/lib.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import { HOST_CALL_TIMING, RpcClient } from "@haibun/core/lib/transport/adapters/rpc-client.js";
import { actualityAt } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import { RPC_ROUTE, readRpcAnswer, rpcEnvelope, type TActualityId } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { PRESENTED_AUTHORITY_HEADER } from "./domains/web-server.js";
import { streamServedRefusal } from "./pipelines/serve-rpc.js";
import WebServerStepper from "./web-server-stepper.js";

/** The key that signs the calls, another key that holds the same action, and a key whose delegation a case revokes. */
const CALLER = "did:key:zTestCallerOfResentCalls";
const OTHER_CALLER = "did:key:zTestOtherCallerOfResentCalls";
const REVOKED_CALLER = "did:key:zTestRevokedCallerOfResentCalls";
const HOLD_ACTION = "ResendStepper:hold";
const HOLD_METHOD = "ResendStepper-heldFor";
/** The capability a grant of `HOLD_ACTION` rests on, which the verdict names as the chain the call rests on. */
const HOLD_CAPABILITY = "urn:test:hold-grant";

/** Every request the stand-in authority verified, so a case states that the instance verified each send it received. */
let arrivals = 0;
/** Each proof the stand-in authority took, held under the key that presented it, and each key whose delegation a case revoked. */
const taken = new Set<string>();
const revoked = new Set<string>();
/** Each run of the holding step's action, and the outcomes the clients read. */
const HELD: number[] = [];
const ANSWERED: Array<{ count: number }> = [];
/** How the instance replied to each call this feature sent itself: the label the case gave it, whether the reply carried a
 *  result, its refusal's text, and the count the holding step returned with it, which names how many of its calls had begun. */
const SENT: Array<{ label: string; kind: string; said: string; count: number | undefined }> = [];

/** The chain a verdict for `keyId` rests on: the one capability this stand-in granted it. */
const restingOn = (keyId: string): TRestsOn => ({
	capabilities: [HOLD_CAPABILITY],
	controllers: [keyId],
	delegators: [],
	delegation: { label: "TestGrant", id: HOLD_CAPABILITY },
	holder: HOLDER_KIND.agent,
});

/** The authority a request presents for `keyId`, and the proof it carries, which names that key. */
const presentedBy = (keyId: string): string => `fake action="${HOLD_ACTION}" key="${keyId}"`;
const proofOf = (keyId: string, nonce: string): string => `keyId="${keyId}" headers="(request-target) digest" created="1700000000" expires="1700000060" signature="${nonce}"`;

/**
 * A stand-in authority that takes each proof once. It accepts a request whose proof names a key and the action it invokes, where
 * that key holds the action, refuses a key whose delegation a case revoked, and refuses a request that presents a proof it accepted
 * for that key already, which is how an instance's replay protection refuses a captured request. It attributes a proof to the key
 * the request presents, so one case can state two callers carrying one proof's bytes.
 */
const proofTakingVerifier = (): IAuthorityVerifier =>
	stubVerifier({
		verify: (evidence: TAuthorityEvidence): Promise<TVerdict> => {
			if (evidence.kind !== "request") return Promise.resolve({ ok: false, error: "the stand-in authority verifies a presented request only" });
			arrivals++;
			const headers = Object.fromEntries(Object.entries(evidence.headers).map(([name, value]) => [name.toLowerCase(), value]));
			const presented = headers[PRESENTED_AUTHORITY_HEADER] ?? "";
			const action = /action="([^"]+)"/.exec(presented)?.[1];
			const signature = headers.signature ?? "";
			const keyId = /key="([^"]+)"/.exec(presented)?.[1] ?? /keyId="([^"]+)"/.exec(signature)?.[1];
			if (action === undefined || keyId === undefined)
				return Promise.resolve({ ok: false, error: "the request doesn't present the action it invokes and the key that presents it" });
			if (revoked.has(keyId)) return Promise.resolve({ ok: false, error: `the delegation to ${keyId} is revoked` });
			// The holding step states no level for the count it returns, so its caller reads at confidential.
			const granted = [HOLD_ACTION, readAction(Access.confidential)];
			if (!capabilityAllows(granted, action)) return Promise.resolve({ ok: false, error: `${keyId} doesn't hold ${action}` });
			// The first send under a key and a proof runs its call. A later send under that pair is a captured request, which the
			// instance's replay protection refuses.
			const proof = `${keyId}:${signature}`;
			if (taken.has(proof)) return Promise.resolve({ ok: false, error: `the proof ${keyId} presented was taken by a call this instance served already` });
			taken.add(proof);
			return Promise.resolve({ ok: true, principal: keyId, allowedAction: granted, invoked: action, restsOn: restingOn(keyId) });
		},
	});

/** Signs a call as `RpcClient` has it: a fresh proof for every send of the call, over the bytes that state one call id. */
const proofSigner = (): TRequestSigner => {
	let signed = 0;
	return (request: TOutgoingRequest, action: string) => {
		signed++;
		return Promise.resolve({ ...request.headers, [PRESENTED_AUTHORITY_HEADER]: `fake action="${action}" key="${CALLER}"`, signature: proofOf(CALLER, `fake-${signed}`) });
	};
};

/** Clears what the stand-in authority and the holding step recorded, so each case counts its own sends. */
const forgetServedCalls = (): void => {
	arrivals = 0;
	HELD.length = 0;
	ANSWERED.length = 0;
	SENT.length = 0;
	taken.clear();
	revoked.clear();
};

/** Sends one call to the holding step at `base` under the authority and proof `send` states, and records the reply or refusal it read. */
async function sendHeld(base: string, actualityId: TActualityId, send: { label: string; callId: string; presented: string; proof: string; hold: number }): Promise<void> {
	const answer = await readRpcAnswer(
		HOLD_METHOD,
		await fetch(`${base}${RPC_ROUTE}${encodeURIComponent(HOLD_METHOD)}`, {
			method: "POST",
			headers: { "content-type": "application/json", [PRESENTED_AUTHORITY_HEADER]: send.presented, signature: send.proof },
			body: rpcEnvelope({ id: send.callId, method: HOLD_METHOD, params: { hold: send.hold }, actualityId }),
		}),
	);
	const answered = answer.kind === "answered" ? z.object({ count: z.number() }).safeParse(answer.body) : undefined;
	SENT.push({ label: send.label, kind: answer.kind, said: answer.kind === "answered" ? "" : answer.error, count: answered?.success ? answered.data.count : undefined });
}

/** A step that holds open past a client's timeout, and the steps that replay the calls this instance served. */
class ResendStepper extends AStepper {
	description = "Holds a step open past a client's timeout and replays the calls this instance served.";
	cycles = declaresTestDomains();
	steps = declareSteps({
		takeEachProofOnce: {
			description: TEST_STEP,
			exact: "each proof this instance accepts is taken once",
			action: () => {
				heldAuthority(this.getWorld().runtime, "registering a stand-in authority").registerVerifier(proofTakingVerifier());
				return Promise.resolve(OK);
			},
		},
		heldFor: {
			description: TEST_STEP,
			gwta: `hold for {hold: ${DOMAIN_DURATION}}`,
			capability: HOLD_ACTION,
			contract: { products: TEST_DOMAIN.count, actionType: OUTSIDE_ACTION.send },
			action: async ({ hold }) => {
				// The hold is a real length of time: the call's timeout, the round trip, and the client's retry are the platform's own
				// timers, so a test of them doesn't replace the clock. The client's timeout is a fraction of the hold, so the hold
				// passes it by a known ratio rather than by a guessed margin.
				HELD.push(Number(hold));
				await this.getWorld().clock.wait(Number(hold));
				return actionOKWithProducts({ count: HELD.length });
			},
		},
		callHeldAgain: {
			description: TEST_STEP,
			gwta: `the client at {url: ${DOMAIN_LINK}} calls the holding step for {hold: ${DOMAIN_DURATION}} under {timeout: ${DOMAIN_DURATION}}`,
			action: async ({ url, hold, timeout }) => {
				const base = String(url);
				// A host's first request loads what its dispatch needs, so the handshake that opens a client's session isn't the call
				// under test: another client, under the time limit a host's client states, opens the session first.
				await new RpcClient({ baseUrl: base, timing: HOST_CALL_TIMING, fetchImpl: fetch }).handshake();
				const client = new RpcClient({
					baseUrl: base,
					sign: proofSigner(),
					timing: { timeoutMs: Number(timeout), maxAttempts: 12, baseDelayMs: Math.max(1, Math.floor(Number(timeout) / 3)) },
					fetchImpl: fetch,
				});
				try {
					await client.handshake();
					ANSWERED.push(await client.call(HOLD_METHOD, { hold: Number(hold) }, z.object({ count: z.number() }), [0, 1, 1, 1], { action: HOLD_ACTION }));
				} catch (err) {
					return actionNotOK(`the client's call reached no outcome: ${errorDetail(err)}`);
				}
				return OK;
			},
		},
		sendServedCalls: {
			description: TEST_STEP,
			gwta: `this instance sends a call it serves at {url: ${DOMAIN_LINK}} as {key: ${DOMAIN_LINK}} under {proof: ${DOMAIN_LINK}} for {callId: ${DOMAIN_LINK}}`,
			action: async ({ url, key, proof, callId }) => {
				const base = String(url);
				const actualityId = await actualityAt(base);
				await sendHeld(base, actualityId, { label: "served", callId: String(callId), presented: presentedBy(String(key)), proof: String(proof), hold: 0 });
				return OK;
			},
		},
		replayServedProof: {
			description: TEST_STEP,
			gwta: `this instance presents {proof: ${DOMAIN_LINK}} again at {url: ${DOMAIN_LINK}} for {callId: ${DOMAIN_LINK}}`,
			action: async ({ url, proof, callId }) => {
				const base = String(url);
				const actualityId = await actualityAt(base);
				// The same proof, the same call id and the same parameters: the instance's replay protection refuses it.
				await sendHeld(base, actualityId, { label: "same-proof", callId: String(callId), presented: presentedBy(CALLER), proof: String(proof), hold: 0 });
				return OK;
			},
		},
		streamOneCallTwice: {
			description: TEST_STEP,
			gwta: `this instance streams {callId: ${DOMAIN_LINK}} at {url: ${DOMAIN_LINK}} twice, each send under its own proof`,
			action: async ({ url, callId }) => {
				const base = String(url);
				const actualityId = await actualityAt(base);
				for (const label of ["first-stream", "second-stream"]) {
					const res = await fetch(`${base}${RPC_ROUTE}${encodeURIComponent(HOLD_METHOD)}`, {
						method: "POST",
						headers: { "content-type": "application/json", [PRESENTED_AUTHORITY_HEADER]: presentedBy(CALLER), signature: proofOf(CALLER, label) },
						body: rpcEnvelope({ id: String(callId), method: HOLD_METHOD, params: { hold: 0 }, actualityId, stream: true }),
					});
					SENT.push({ label, kind: "stream", said: await res.text(), count: undefined });
				}
				return OK;
			},
		},
		carryProofToOtherParameters: {
			description: TEST_STEP,
			gwta: `this instance presents {proof: ${DOMAIN_LINK}} at {url: ${DOMAIN_LINK}} for {callId: ${DOMAIN_LINK}} holding longer`,
			action: async ({ url, proof, callId }) => {
				const base = String(url);
				const actualityId = await actualityAt(base);
				// The same proof carried over other parameters, which its signature doesn't cover.
				await sendHeld(base, actualityId, { label: "other-parameters", callId: String(callId), presented: presentedBy(CALLER), proof: String(proof), hold: 1 });
				return OK;
			},
		},
		runOneCallIdUnderTwoKeys: {
			description: TEST_STEP,
			gwta: `at {url: ${DOMAIN_LINK}} another key presents {proof: ${DOMAIN_LINK}} for {callId: ${DOMAIN_LINK}}`,
			action: async ({ url, proof, callId }) => {
				const base = String(url);
				const actualityId = await actualityAt(base);
				// Another key's call that states the first key's call id. It presents the proof the first call carried, which this
				// stand-in attributes to the key that presents it, so the two sends differ only in their caller.
				await sendHeld(base, actualityId, { label: "other-key", callId: String(callId), presented: presentedBy(OTHER_CALLER), proof: String(proof), hold: 0 });
				return OK;
			},
		},
		revokeAndResend: {
			description: TEST_STEP,
			gwta: `this instance revokes the delegation of {key: ${DOMAIN_LINK}} at {url: ${DOMAIN_LINK}} and sends each proof of {callId: ${DOMAIN_LINK}}`,
			action: async ({ url, key, callId }) => {
				const base = String(url);
				const actualityId = await actualityAt(base);
				// Once the delegation is revoked, neither the proof the call was served under nor a fresh proof of that call reads
				// its outcome.
				revoked.add(String(key));
				await sendHeld(base, actualityId, {
					label: "revoked-proof",
					callId: String(callId),
					presented: presentedBy(REVOKED_CALLER),
					proof: proofOf(REVOKED_CALLER, "served"),
					hold: 0,
				});
				await sendHeld(base, actualityId, {
					label: "fresh-proof",
					callId: String(callId),
					presented: presentedBy(REVOKED_CALLER),
					proof: proofOf(REVOKED_CALLER, "again"),
					hold: 0,
				});
				return OK;
			},
		},
	});
}

const steppers = [AuthorityStepper, WebServerStepper, ResendStepper];

/** The labelled reply this feature recorded for `label`. */
const said = (label: string) => SENT.find((entry) => entry.label === label);

/** The feature line that starts the instance's RPC surface and installs the stand-in authority. */
const LISTENING = `
webserver is listening for "resent-call"
each proof this instance accepts is taken once`;

/** Starts an instance at `port` whose steps include `replays`, and returns how far its feature reached. */
async function serveCalls(port: number, replays: string[]) {
	const feature = { path: "/features/resent-call.feature", content: `${LISTENING}\n${replays.join("\n")}\n` };
	return await passWithDefaults([feature], steppers, {
		...DEF_PROTO_OPTIONS,
		moduleOptions: { [getStepperOptionName(WebServerStepper, "PORT")]: String(port), [getStepperOptionName(WebServerStepper, "RPC")]: "true" },
	});
}

/** The reason a feature's own steps refused, as the steps that didn't hold state them. */
const refusedSteps = (run: { featureResults?: Array<{ stepResults: Array<{ ok: boolean }> }> }) => JSON.stringify(run.featureResults?.[0]?.stepResults.filter((step) => !step.ok));

describe("a call the client sends again", () => {
	it("reads its first attempt's outcome, and the step's action runs once", async () => {
		const port = await freePort();
		forgetServedCalls();
		const result = await serveCalls(port, [`the client at "http://localhost:${port}" calls the holding step for 120ms under 30ms`]);
		expect(result.ok, refusedSteps(result)).toBe(true);
		expect(arrivals, "the client sent the call again under a proof of its own").toBeGreaterThan(1);
		expect(HELD, "the holding step's action ran once for one call").toHaveLength(1);
		expect(ANSWERED, "the client read the outcome of the call that ran").toEqual([{ count: 1 }]);
	});

	it("runs a streamed call's step once, and refuses a later send of it, whose chunks went to the first", async () => {
		const port = await freePort();
		forgetServedCalls();
		const result = await serveCalls(port, [`this instance streams "call-streamed" at "http://localhost:${port}" twice, each send under its own proof`]);
		expect(result.ok, refusedSteps(result)).toBe(true);
		expect(HELD, "the holding step's action ran once for one call").toHaveLength(1);
		expect(said("first-stream")?.said).toBe("");
		expect(JSON.parse(said("second-stream")?.said ?? ""), "the stream ends with the refusal whole").toEqual(streamServedRefusal(HOLD_METHOD));
	});

	it("refuses a repeat of a served proof, rather than returning the outcome it holds", async () => {
		const port = await freePort();
		forgetServedCalls();
		const proof = proofOf(CALLER, "served");
		const url = `http://localhost:${port}`;
		const result = await serveCalls(port, [
			`this instance sends a call it serves at "${url}" as "${CALLER}" under "${proof}" for "call-served"`,
			`this instance presents "${proof}" again at "${url}" for "call-served"`,
		]);
		expect(result.ok, refusedSteps(result)).toBe(true);
		expect(arrivals, "the instance verified each send it received").toBe(2);
		expect(said("served"), "a call this instance served returns its own count").toMatchObject({ kind: "answered", count: 1 });
		expect(said("same-proof"), "a repeat of a served proof is refused as the replay it is").toMatchObject({
			kind: "refused",
			said: expect.stringContaining("was taken by a call this instance served already"),
		});
		expect(HELD, "the refused send ran no step of its own").toHaveLength(1);
	});

	it("refuses a served proof carried over other parameters", async () => {
		const port = await freePort();
		forgetServedCalls();
		const proof = proofOf(CALLER, "served");
		const url = `http://localhost:${port}`;
		const result = await serveCalls(port, [
			`this instance sends a call it serves at "${url}" as "${CALLER}" under "${proof}" for "call-parameters"`,
			`this instance presents "${proof}" at "${url}" for "call-parameters" holding longer`,
		]);
		expect(result.ok, refusedSteps(result)).toBe(true);
		expect(said("served"), "a call this instance served returns its own count").toMatchObject({ kind: "answered", count: 1 });
		expect(said("other-parameters"), "a served proof carried over other parameters is refused").toMatchObject({
			kind: "refused",
			said: expect.stringContaining("was taken by a call this instance served already"),
		});
		expect(HELD, "the refused send ran no step of its own").toHaveLength(1);
	});

	it("runs another key's call of one call id as its own call", async () => {
		const port = await freePort();
		forgetServedCalls();
		const proof = proofOf(CALLER, "served");
		const url = `http://localhost:${port}`;
		const result = await serveCalls(port, [
			`this instance sends a call it serves at "${url}" as "${CALLER}" under "${proof}" for "call-shared"`,
			`at "${url}" another key presents "${proof}" for "call-shared"`,
		]);
		expect(result.ok, refusedSteps(result)).toBe(true);
		expect(said("served"), "the first key's call returns its own count").toMatchObject({ kind: "answered", count: 1 });
		expect(said("other-key"), "another key's call of the same call id runs its own call").toMatchObject({ kind: "answered", count: 2 });
		expect(HELD, "each caller's call reached the step once").toHaveLength(2);
	});

	it("refuses each send under a revoked delegation, however it is proved", async () => {
		const port = await freePort();
		forgetServedCalls();
		const proof = proofOf(REVOKED_CALLER, "served");
		const url = `http://localhost:${port}`;
		const result = await serveCalls(port, [
			`this instance sends a call it serves at "${url}" as "${REVOKED_CALLER}" under "${proof}" for "call-revoked"`,
			`this instance revokes the delegation of "${REVOKED_CALLER}" at "${url}" and sends each proof of "call-revoked"`,
		]);
		expect(result.ok, refusedSteps(result)).toBe(true);
		expect(said("revoked-proof"), "the proof a served call carried is refused once its delegation is revoked").toMatchObject({
			kind: "refused",
			said: expect.stringContaining("is revoked"),
		});
		expect(said("fresh-proof"), "a fresh proof of that call is refused too").toMatchObject({ kind: "refused", said: expect.stringContaining("is revoked") });
		expect(HELD, "the served call ran its step once, and neither revoked send ran one").toHaveLength(1);
	});
});
