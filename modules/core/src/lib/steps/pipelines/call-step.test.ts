import { READS_NOTHING_ITSELF } from "../../domains/actions.js";
import { beforeAll, describe, expect, it } from "vitest";
import { AStepper, declareSteps } from "../domains/stepper.js";
import { actionOK, actionOKWithProducts } from "../../domains/util.js";
import { failWithDefaults, passWithDefaults, warmPipeline } from "../../test/lib.js";
import { TEST_STEP } from "../../test/test-step.js";
import { TEST_DOMAIN, declaresTestDomains } from "../../test/test-domains.js";
import { Access } from "../../domains/resources.js";
import { runAuthorizedWith, runInTurn } from "../../domains/capability-context.js";
import { stepMethodName } from "../domains/step-method.js";
import { runSteppers } from "../../actuality/domains/world.js";
import AuthorityStepper from "../../../steps/authority-stepper.js";
import Haibun from "../../../steps/haibun-stepper.js";
import { QUALIFIER } from "../../domains/qualifiers.js";
import { runRegistry } from "./step-registry.js";
import { buildFeatureStepForTransport, NO_INPUT, StepCalls } from "./call-step.js";
import { allocateSyntheticSeqPath } from "../../domains/host-id.js";
import { relationChange } from "../domains/contract.js";
import { unreadSaid } from "../../actuality/derivations/step-records.js";
import { proveStep, stepperContext } from "../../actuality/pipelines/step-dispatch.js";
import type { TActionResult, TStepResult } from "../../domains/protocol.js";
import { DOMAIN_NUMBER } from "../../domains/domains.js";
import { invalidInputLead, requiredParameterSaid } from "../derivations/tool-validation.js";

beforeAll(warmPipeline);

/** A step that takes a count, and a step that calls it without one. */
class CountStepper extends AStepper {
	description = "A step that takes a count, and a step that calls it without one.";
	private async withoutCount(): Promise<TActionResult> {
		return (await StepCalls.of(this.getWorld(), [this]).stated(TAKE_COUNT, {})).result;
	}
	steps = declareSteps({
		takeCount: { description: TEST_STEP, gwta: `take {count: ${DOMAIN_NUMBER}}`, action: () => actionOK() },
		callWithout: { description: TEST_STEP, gwta: "call without a count", action: () => this.withoutCount() },
	});
}
const TAKE_COUNT = stepMethodName(CountStepper.name, "takeCount");

describe("a step's call whose input the step it calls doesn't accept", () => {
	it("fails the step that makes it, naming the call and what its input lacks, since the step's caller stated no such field", async () => {
		const failed = (await failWithDefaults("call without a count", [CountStepper])).featureResults[0]?.stepResults.at(-1);
		expect(failed?.errorMessage).toContain(invalidInputLead(TAKE_COUNT));
		expect(failed?.errorMessage).toContain(requiredParameterSaid("count"));
		expect(failed, "no field to correct").not.toHaveProperty("refused");
	});
});

/** The action of the step that moves, which the step that shows where it moved to doesn't require. */
const MOVES = "MovingStepper:move";
/** What the step that moves returns itself, and what the read that answers it returns. */
const [MOVED, READ] = [{ count: 1 }, { count: 2 }];
/** The action of the read that states no level, whose holders read what it returns. */
const OVERHEARS = "MovingStepper:overhear";
/** What the caller of the step that returns a value which states no level, and of the read whose action it holds, was returned. */
let returned: { told: TStepResult; overheard: TStepResult } | undefined;
/** What the caller that may not make the read received. */
let answered: TStepResult | undefined;

/** A step that writes at a level its caller states, a step whose result another step answers, and the calls of each that a test states. */
class MovingStepper extends AStepper {
	description = "Steps that a caller calls by name: one that requires a level, and one that a read answers.";
	cycles = declaresTestDomains();
	private calls = () => StepCalls.of(this.getWorld(), runSteppers(this.getWorld()));
	private async toldAndOverheard(): Promise<TActionResult> {
		const world = this.getWorld();
		const returnedOf = (step: string) => {
			const tool = runRegistry(world).named(stepMethodName(MovingStepper.name, step));
			return this.calls().returned(() => proveStep(stepperContext(world, runSteppers(world)), buildFeatureStepForTransport(tool, NO_INPUT, allocateSyntheticSeqPath(world))), tool);
		};
		returned = { told: await returnedOf("tell"), overheard: await returnedOf("overhear") };
		return actionOK();
	}
	steps = declareSteps({
		writeAtALevel: {
			capability: READS_NOTHING_ITSELF,
			description: TEST_STEP,
			gwta: "write at a level",
			requiresQualifiers: ["atAccess"],
			contract: { changes: [] },
			action: () => actionOK(),
		},
		callTheWrite: {
			description: TEST_STEP,
			gwta: "call the write",
			readsQualifiers: ["atAccess"],
			action: async () => (await this.calls().stated(stepMethodName(MovingStepper.name, "writeAtALevel"), {})).result,
		},
		move: {
			description: TEST_STEP,
			gwta: "move",
			capability: MOVES,
			answeredBy: "showWhere",
			contract: { products: TEST_DOMAIN.count, changes: [] },
			action: () => actionOKWithProducts(MOVED),
		},
		showWhere: { description: TEST_STEP, gwta: "show where", readsAt: Access.confidential, contract: { products: TEST_DOMAIN.count }, action: () => actionOKWithProducts(READ) },
		tell: { description: TEST_STEP, gwta: "tell", contract: { products: TEST_DOMAIN.count, changes: [relationChange("tells")] }, action: () => actionOKWithProducts(MOVED) },
		overhear: { description: TEST_STEP, gwta: "overhear", capability: OVERHEARS, contract: { products: TEST_DOMAIN.count }, action: () => actionOKWithProducts(READ) },
		callEach: { description: TEST_STEP, gwta: "call the telling and the overhearing", action: () => this.toldAndOverheard() },
		callEachInATurn: {
			description: TEST_STEP,
			gwta: "call each in a turn that opens at unrestricted",
			action: () => runInTurn({ agent: "a-model", opensAt: Access.unrestricted, records: [] }, () => this.toldAndOverheard()),
		},
		moveUnread: {
			description: TEST_STEP,
			gwta: "move without a read",
			action: () =>
				runAuthorizedWith([MOVES], async () => {
					const move = stepMethodName(MovingStepper.name, "move");
					const { result } = await this.calls().stated(move, {});
					answered = await this.calls().answered(runRegistry(this.getWorld()).named(move), result);
					return actionOK();
				}),
		},
	});
}

describe("a call of a step that requires a qualifier", () => {
	const lastOf = async (line: string) => (await passWithDefaults(line, [Haibun, AuthorityStepper, MovingStepper])).featureResults[0]?.stepResults.at(-1);

	it("is refused where the call doesn't state it, and runs in a call that does", async () => {
		expect(await lastOf("call the write"), "no level is stated").toMatchObject({ ok: false, errorMessage: expect.stringContaining(QUALIFIER.atAccess.phrase) });
		expect(await lastOf(`at access ${Access.confidential}, call the write`)).toMatchObject({ ok: true });
	});
});

describe("the answer to a call whose step another step answers", () => {
	it("is the step's own result where its caller may not run the read, since the step took effect", async () => {
		await passWithDefaults("move without a read", [AuthorityStepper, MovingStepper]);
		expect(answered).toMatchObject({ ok: true, products: MOVED });
	});
});

describe("what the caller of a step is returned where it is outside the proof", () => {
	const CALL_EACH = "call the telling and the overhearing";

	it("holds no value that states no level where the call reads at unrestricted or disclosed, and the level of the value", async () => {
		await passWithDefaults(`reading at ${Access.unrestricted}, ${CALL_EACH}`, [Haibun, AuthorityStepper, MovingStepper]);
		expect(returned?.told).toMatchObject({ ok: true, unread: Access.confidential });
		expect(returned?.told).not.toHaveProperty("products");
		expect(unreadSaid(Access.confidential)).toContain(Access.confidential);
	});

	it("holds what a read returned that states an action of its own, which the call holds", async () => {
		await passWithDefaults(`reading at ${Access.unrestricted}, ${CALL_EACH}`, [Haibun, AuthorityStepper, MovingStepper]);
		expect(returned?.overheard).toMatchObject({ ok: true, products: READ });
		expect(returned?.overheard).not.toHaveProperty("unread");
	});

	it("holds no value that states no level where the call names the confidential records it reads, and what a read returned whose action it holds", async () => {
		await passWithDefaults("call each in a turn that opens at unrestricted", [Haibun, AuthorityStepper, MovingStepper]);
		expect(returned?.told).toMatchObject({ ok: true, unread: Access.confidential });
		expect(returned?.told).not.toHaveProperty("products");
		expect(returned?.overheard).toMatchObject({ ok: true, products: READ });
	});

	it("holds each value where the call reads at confidential", async () => {
		await passWithDefaults(CALL_EACH, [Haibun, AuthorityStepper, MovingStepper]);
		expect(returned).toMatchObject({ told: { ok: true, products: MOVED }, overheard: { ok: true, products: READ } });
		expect(returned?.told).not.toHaveProperty("unread");
	});
});
