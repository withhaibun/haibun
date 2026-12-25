/**
 * The kind of a call sets an EARL assertion's mode: a write in a call attributed to an
 * agent is `automatic` through every combinator its statement runs through, on another host and in a step another step calls, so the
 * quorum rule's `manual` fact holds for a person's own direct call alone. A call the instance's own key signs, whose chain states a
 * software agent as its holder, arrives at another host as an agent's, so what it writes there is `automatic` too.
 */
import { describe, expect, it } from "vitest";
import LogicStepper from "../logic-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import { passWithDefaults, personCall } from "@haibun/core/lib/test/lib.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import type { StepRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import { hostScopedMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { actionOK } from "@haibun/core/lib/domains/util.js";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import { attestationId, EARL_LABEL, EARL_MODE, EARL_OUTCOME, quorumTestCase, type TAttested } from "@haibun/core/lib/domains/earl.js";
import { attributedCall, CALLER_KIND, runInCall, verifiedCallerAt, type TCallContext } from "@haibun/core/lib/domains/capability-context.js";
import { HOLDER_KIND } from "@haibun/core/lib/domains/caveats.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { writeAttestation } from "@haibun/core/lib/records/pipelines/earl-assertions.js";
import { recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { callStatedStepFrom, callStepFrom } from "@haibun/core/lib/steps/pipelines/call-step.js";
import { DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { stubVerifier } from "@haibun/core/lib/test/fake-authority.js";
import { SessionAuthority } from "@haibun/core/lib/pipelines/session-authority.js";
import { AUTHORITY_KEY } from "@haibun/core/lib/domains/session-authority.js";
import { actualityClock } from "@haibun/core/lib/actuality/root.js";

const ATTEST = "AttestStepper";
const KEY = "did:key:keiko";
const INSTANCE_KEY = "did:key:instance-a";
const MODEL = "did:example:model";
const ON_HOST = 2;
const ASSERTOR = { id: "urn:test:attest", name: "the attest stepper" };
const ATTESTED: TAttested = { step: "0.1", outcome: EARL_OUTCOME.passed, info: "granted", used: [], accessLevel: Access.private, testCaseLevel: Access.private };
const changeRequest = (id: string) => ({ label: "Proposal", id });

/** A step that attests a change request, a step that attests one through a call it makes in turn, and the copy of the first that
 *  `on host` reaches as another host's step. */
class AttestStepper extends AStepper {
	description = "Attests a change request in the call in force, directly and through a call it makes in turn.";
	private steppers: AStepper[] = [];
	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}
	attach(registry: StepRegistry) {
		const local = registry.get(`${ATTEST}-attest`);
		if (local !== undefined) registry.inject([{ ...local, descriptor: { ...local.descriptor, method: hostScopedMethodName(ON_HOST, `${ATTEST}-attest`) } }]);
	}
	detach() {
		// The injected step stays in the registry for the test that reads it.
	}
	steps = declareSteps({
		attest: {
			description: TEST_STEP,
			gwta: `attest {id: ${DOMAIN_TEXT}}`,
			action: async ({ id }) => {
				await writeAttestation(this.getWorld().shared.getStore(), ASSERTOR, changeRequest(String(id)), ATTESTED, new Date().toISOString());
				return actionOK();
			},
		},
		attestThroughCall: {
			description: TEST_STEP,
			gwta: `call to attest {id: ${DOMAIN_TEXT}}`,
			action: async ({ id }) => (await callStepFrom({ getWorld: () => this.getWorld(), steppers: this.steppers }, `${ATTEST}-attest`, { id })).result,
		},
	});
}

async function actuality() {
	const result = await passWithDefaults("passes", [Haibun, LogicStepper, TestSteps, AttestStepper]);
	expect(result.ok, result.failure?.error.message).toBe(true);
	const { world } = result;
	// A person's verified call rests on a chain, which a step dispatched beneath it checks for revocation through the authority.
	const authority = new SessionAuthority(actualityClock());
	authority.registerVerifier(stubVerifier({ verify: async () => ({ ok: false as const, error: "the test verifies no proof" }) }));
	world.runtime.keys[AUTHORITY_KEY] = authority;
	return { getWorld: () => world, steppers: world.runtime.steppers ?? [] };
}

/** The mode of the attestation of `id` the key `by` wrote. */
async function modeOf(from: Awaited<ReturnType<typeof actuality>>, id: string, by = KEY): Promise<unknown> {
	const record = changeRequest(id);
	const store = from.getWorld().shared.getStore();
	const modes = [EARL_MODE.manual, EARL_MODE.automatic];
	const written = await Promise.all(
		modes.map((mode) => recordOf(store, EARL_LABEL.assertion, attestationId(curieOf(record), quorumTestCase(record).id, by, mode), AccessQuery.all)),
	);
	return written.find((held) => held !== undefined)?.mode;
}

/** The call another host's request-verification boundary states for a request the instance's own key signed, without an outside caller:
 *  its chain is the root's delegation to the instance's key, which states a software agent as its holder. */
const instanceSigned = (): TCallContext =>
	verifiedCallerAt({
		held: [EVERY_ACTION],
		principal: INSTANCE_KEY,
		restsOn: {
			capabilities: ["urn:zcap:root:host-2", "urn:cap:instance"],
			controllers: ["did:example:host-2", INSTANCE_KEY],
			delegators: [],
			delegation: { label: "Capability", id: "urn:cap:instance" },
			holder: HOLDER_KIND.agent,
		},
	});

/** Each statement an agent's call runs an attestation through: the step it calls, that step's input, and the change request it attests. */
const THROUGH: [string, string, Record<string, unknown>, string][] = [
	["the step itself", `${ATTEST}-attest`, { id: "a0" }, "a0"],
	["`and`", "LogicStepper-allOf", { statements: 'passes and attest "a1"' }, "a1"],
	["`if … then`", "LogicStepper-ifThen", { condition: "passes", action: 'attest "a2"' }, "a2"],
	["on host", "Haibun-onHost", { hostId: ON_HOST, statement: 'attest "a3"' }, "a3"],
	["a call it makes in turn", `${ATTEST}-attestThroughCall`, { id: "a5" }, "a5"],
];

describe("an attestation an agent's call writes", () => {
	it.each(THROUGH)("is automatic through %s", { timeout: 60_000 }, async (_, method, input, id) => {
		const from = await actuality();
		const byAgent: TCallContext = attributedCall(personCall(KEY, [EVERY_ACTION]), MODEL);
		const { result } = await runInCall(byAgent, () => callStatedStepFrom(from, method, input));
		expect(result.ok, result.ok ? undefined : result.errorMessage).toBe(true);
		expect(await modeOf(from, id)).toBe(EARL_MODE.automatic);
	});

	it("is automatic on another host from a call the instance's own key signed without an outside caller", { timeout: 60_000 }, async () => {
		const from = await actuality();
		const call = instanceSigned();
		expect(call.callerKind).toBe(CALLER_KIND.agent);
		const { result } = await runInCall(call, () => callStatedStepFrom(from, "Haibun-onHost", { hostId: ON_HOST, statement: 'attest "i1"' }));
		expect(result.ok, result.ok ? undefined : result.errorMessage).toBe(true);
		expect(await modeOf(from, "i1", INSTANCE_KEY)).toBe(EARL_MODE.automatic);
	});

	it("is manual where the person's own key made the call, which no agent is attributed to", { timeout: 60_000 }, async () => {
		const from = await actuality();
		const { result } = await runInCall(personCall(KEY, [EVERY_ACTION]), () => callStatedStepFrom(from, "LogicStepper-allOf", { statements: 'passes and attest "p1"' }));
		expect(result.ok, result.ok ? undefined : result.errorMessage).toBe(true);
		expect(await modeOf(from, "p1")).toBe(EARL_MODE.manual);
	});
});
