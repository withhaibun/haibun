/**
 * An action the quorum lists runs only as the call of an invoked change request granted for that action: the dispatch gate refuses it to a caller that holds every action, and to an invoked call of another action, including
 * a step dispatched beneath the invoked step. An action that a statement states a person confirms (`confirming`) is held in the same way, and its invoked call runs there only where a person attests the change request.
 */
import { describe, expect, it } from "vitest";
import { passWithDefaults } from "../../test/lib.js";
import { LogicStepper } from "../../test/logic-stepper.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import { AStepper, declareSteps } from "../domains/stepper.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { OK } from "../../domains/protocol.js";
import { TEST_STEP } from "../../test/test-step.js";
import { declareQuorum, DeclaredQuorumSchema } from "../../domains/quorum.js";
import { RUN_AUTHORITY, runAuthorizedWith, runConfirming, runInTurn } from "../../domains/capability-context.js";
import { NamedActionSchema } from "../../domains/actions.js";
import { REFUSAL_CAUSE, REMEDY } from "../../domains/refusal.js";
import { stepMethodName } from "../domains/step-method.js";
import { carriedRefusal } from "../../transport/domains/rpc-wire.js";
import { HOLDER_KIND } from "../../domains/caveats.js";
import { WRITE_FILES_ACTION } from "../../domains/storage-port.js";
import { NO_INPUT, StepCalls } from "./call-step.js";
import { requireHeld } from "./gate.js";

const ISSUER = "IssuerStepper";
const [ISSUE, NOTIFY, ISSUE_THEN_NOTIFY] = [stepMethodName(ISSUER, "issue"), stepMethodName(ISSUER, "notify"), stepMethodName(ISSUER, "issueThenNotify")];
const COPY = stepMethodName(ISSUER, "copy");
const QUORUM = DeclaredQuorumSchema.parse({
	required: 2,
	attesterKinds: [HOLDER_KIND.person],
	agentKeys: [],
	actions: [`${ISSUER}:issue`, `${ISSUER}:notify`, WRITE_FILES_ACTION],
	invokeStep: stepMethodName(ISSUER, "invoke"),
	proposeStep: stepMethodName(ISSUER, "propose"),
});
const GRANT = "Note:grant-1";
const [CONFIRMED, UNCONFIRMED] = [
	{ grant: GRANT, confirmed: true },
	{ grant: GRANT, confirmed: false },
];
/** An action the quorum doesn't list. */
const COPIES = NamedActionSchema.parse(`${ISSUER}:copy`);

/** Steps whose actions the quorum lists, a step it doesn't list that dispatches one of them, a step whose argument requires one of them, and the
 *  declaration of the quorum. */
class IssuerStepper extends AStepper {
	description = "Steps whose actions run only as an invoked change request's call, and a step that dispatches one of them.";
	private steppers: AStepper[] = [];
	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
		declareQuorum(world.runtime, QUORUM);
	}
	steps = declareSteps({
		issue: { description: TEST_STEP, gwta: "issue the credential", capability: `${ISSUER}:issue`, action: () => OK },
		notify: { description: TEST_STEP, gwta: "notify the holder", capability: `${ISSUER}:notify`, action: () => OK },
		issueThenNotify: {
			description: TEST_STEP,
			gwta: "issue then notify",
			capability: `${ISSUER}:chain`,
			action: async () => (await StepCalls.of(this.getWorld(), this.steppers).typed(NOTIFY, NO_INPUT)).result,
		},
		copy: {
			description: TEST_STEP,
			gwta: `copy the credential( to {where: text})?`,
			capability: `${ISSUER}:copy`,
			action: ({ where }) => {
				if (where !== undefined) requireHeld(this.getWorld(), WRITE_FILES_ACTION);
				return OK;
			},
		},
	});
}

async function actuality() {
	const result = await passWithDefaults([{ path: "/features/start.feature", content: 'given started as "yes"' }], [Haibun, VariablesStepper, LogicStepper, IssuerStepper]);
	expect(result.ok, result.failure?.error.message).toBe(true);
	return StepCalls.of(result.world, result.world.runtime.steppers ?? []);
}

const UNINVOKED = { refused: { cause: REFUSAL_CAUSE.uninvoked, requires: QUORUM.invokeStep }, remedy: { do: REMEDY.call, step: QUORUM.proposeStep } };

describe("an action the quorum lists", () => {
	it("is refused to a caller that holds every action, outside an invoked change request's call", async () => {
		const calls = await actuality();
		const refused = await runAuthorizedWith(RUN_AUTHORITY, () => calls.stated(ISSUE, NO_INPUT)).then(() => ({}), carriedRefusal);
		expect(refused).toEqual(UNINVOKED);
	});
	it("is refused to that caller where the call's argument requires it, and the step's other calls run", async () => {
		const calls = await actuality();
		const copied = (input: Record<string, unknown>) => runAuthorizedWith(RUN_AUTHORITY, async () => (await calls.stated(COPY, input)).result);
		expect(await copied({ where: "a.txt" }).catch(carriedRefusal)).toMatchObject(UNINVOKED);
		expect(await copied(NO_INPUT)).toMatchObject({ ok: true });
	});
	it("runs as the call of a change request granted for its action", async () => {
		const calls = await actuality();
		const { result } = await runAuthorizedWith(RUN_AUTHORITY, () => calls.invoked(UNCONFIRMED, ISSUE, NO_INPUT));
		expect(result.ok, result.ok ? undefined : result.errorMessage).toBe(true);
	});
	it("is refused to the invoked call of another action, and beneath it", async () => {
		const calls = await actuality();
		const { result } = await runAuthorizedWith(RUN_AUTHORITY, () => calls.invoked(UNCONFIRMED, ISSUE_THEN_NOTIFY, NO_INPUT));
		expect(result).toMatchObject({ ok: false, ...UNINVOKED });
	});
});

describe("an action that a statement states a person confirms", () => {
	/** The result of `call`, made by a caller that holds every action inside a statement that states a person confirms `COPIES`. */
	const ruled = <T>(call: () => Promise<T>) => runAuthorizedWith(RUN_AUTHORITY, () => runConfirming([COPIES], call));
	it("is refused there to a caller that holds every action, and runs outside the statement", async () => {
		const calls = await actuality();
		expect(await ruled(() => calls.stated(COPY, NO_INPUT)).then(() => ({}), carriedRefusal)).toEqual(UNINVOKED);
		expect((await runAuthorizedWith(RUN_AUTHORITY, () => calls.stated(COPY, NO_INPUT))).result).toMatchObject({ ok: true });
	});
	it("runs as the call of a change request that a person attests, and not of one that only software agents attest", async () => {
		const calls = await actuality();
		expect((await ruled(() => calls.invoked(CONFIRMED, COPY, NO_INPUT))).result).toMatchObject({ ok: true });
		expect(await ruled(() => calls.invoked(UNCONFIRMED, COPY, NO_INPUT)).then(() => ({}), carriedRefusal)).toEqual(UNINVOKED);
	});
	it("stays held in a statement that states another action, and in a model's turn that opened there", async () => {
		const calls = await actuality();
		const copies = () => calls.stated(COPY, NO_INPUT).then(() => ({}), carriedRefusal);
		expect(await ruled(() => runConfirming([NamedActionSchema.parse(`${ISSUER}:chain`)], copies))).toEqual(UNINVOKED);
		expect(await ruled(() => runInTurn({ agent: "capitalize/tools" }, copies))).toEqual(UNINVOKED);
	});
});
