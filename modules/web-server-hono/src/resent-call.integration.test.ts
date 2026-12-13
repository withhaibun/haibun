/**
 * A call the client sends again after its own timeout reads the outcome of its first attempt. A call is signed once, before its
 * first send, so every attempt of one call carries one proof, and the instance's replay protection refuses a proof it took
 * already. The arrival that carries a proof this instance took once reads the outcome of the call that arrived under it first,
 * which awaits that call where it is still running, and the step's action runs once.
 *
 * The stand-in authority here takes each proof once, as a deployment's replay table does, and the holding step states how many times
 * its action ran, so the outcome the client reads carries the count with it.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { capabilityAllows } from "@haibun/core/lib/domains/actions.js";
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
import { PRESENTED_AUTHORITY_HEADER } from "./domains/web-server.js";
import WebServerStepper from "./web-server-stepper.js";

/** The key that signs the calls, and the action and method of the step that holds. */
const CALLER = "did:key:zTestCallerOfResentCalls";
const HOLD_ACTION = "ResendStepper:hold";
const HOLD_METHOD = "ResendStepper-heldFor";
/** The capability a grant of `HOLD_ACTION` rests on, which the verdict names as the chain the call rests on. */
const HOLD_CAPABILITY = "urn:test:hold-grant";

/** Every request the stand-in authority verified, and every proof it took, so a case states that the client sent its call
 *  more than once. */
let arrivals = 0;
const taken = new Set<string>();
/** Each run of the holding step's action, and the outcome the client read. */
const HELD: number[] = [];
const ANSWERED: Array<{ count: number }> = [];

/** The chain a verdict for `keyId` rests on: the one capability this stand-in granted it. */
const restingOn = (keyId: string): TRestsOn => ({
	capabilities: [HOLD_CAPABILITY],
	controllers: [keyId],
	delegation: { label: "TestGrant", id: HOLD_CAPABILITY },
	holder: HOLDER_KIND.agent,
});

/**
 * A stand-in authority that takes each proof once. It accepts a request whose signature names a key and the action it invokes,
 * where that key holds the action, and refuses a request that presents a proof it accepted already, which is how an instance's
 * replay table refuses a call the client sent again.
 */
const proofTakingVerifier = (): IAuthorityVerifier =>
	stubVerifier({
		verify: (evidence: TAuthorityEvidence): Promise<TVerdict> => {
			if (evidence.kind !== "request") return Promise.resolve({ ok: false, error: "the stand-in authority verifies a presented request only" });
			arrivals++;
			const headers = Object.fromEntries(Object.entries(evidence.headers).map(([name, value]) => [name.toLowerCase(), value]));
			const action = headers[PRESENTED_AUTHORITY_HEADER]?.match(/action="([^"]+)"/)?.[1];
			const signature = headers.signature ?? "";
			const keyId = /keyId="([^"]+)"/.exec(signature)?.[1];
			if (action === undefined || keyId === undefined) return Promise.resolve({ ok: false, error: "the request doesn't present the action it invokes and the key that signed it" });
			const granted = [HOLD_ACTION];
			if (!capabilityAllows(granted, action)) return Promise.resolve({ ok: false, error: `${keyId} doesn't hold ${action}` });
			// The first arrival under a proof runs its call. A later arrival under the same proof is the same call sent again, which
			// the instance's replay protection refuses, as an instance refuses a captured request presented twice.
			const proof = `${keyId}:${signature}`;
			if (taken.has(proof)) return Promise.resolve({ ok: false, error: `the proof ${keyId} presented was taken by a call this instance served already` });
			taken.add(proof);
			return Promise.resolve({ ok: true, principal: keyId, allowedAction: granted, invoked: action, restsOn: restingOn(keyId) });
		},
	});

/** Signs a call once, as `RpcClient` does before its first send, so each attempt of one call carries one proof. Each call this
 *  process makes carries a proof of its own, as a key signs each call it makes. */
const proofSigner = (): TRequestSigner => {
	let signed = 0;
	return (request: TOutgoingRequest, action: string) => {
		signed++;
		const signature = `keyId="${CALLER}" headers="(request-target) digest" created="1700000000" expires="1700000060" signature="fake-${signed}"`;
		return Promise.resolve({ ...request.headers, [PRESENTED_AUTHORITY_HEADER]: `fake action="${action}"`, signature });
	};
};

/** A step that holds open past a client's timeout and counts its runs, and a step that calls it as a client of a slow call does. */
class ResendStepper extends AStepper {
	description = "Holds a step open past a client's timeout and calls it with a client that sends a slow call again.";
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
	});
}

const steppers = [AuthorityStepper, WebServerStepper, ResendStepper];

describe("a call the client sends again under one proof", () => {
	it("reads its first attempt's outcome, and the step's action runs once", async () => {
		const port = await freePort();
		arrivals = 0;
		HELD.length = 0;
		ANSWERED.length = 0;
		taken.clear();
		const feature = {
			path: "/features/resent-call.feature",
			content: `
webserver is listening for "resent-call"
each proof this instance accepts is taken once
the client at "http://localhost:${port}" calls the holding step for 120ms under 30ms
`,
		};
		const result = await passWithDefaults([feature], steppers, {
			...DEF_PROTO_OPTIONS,
			moduleOptions: { [getStepperOptionName(WebServerStepper, "PORT")]: String(port), [getStepperOptionName(WebServerStepper, "RPC")]: "true" },
		});
		expect(result.ok, JSON.stringify(result.featureResults?.[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
		expect(arrivals, "the client sent the call again under its first attempt's proof").toBeGreaterThan(1);
		expect(HELD, "the holding step's action ran once for one signed call").toHaveLength(1);
		expect(ANSWERED, "the client read the outcome of the call that ran").toEqual([{ count: 1 }]);
	});
});
