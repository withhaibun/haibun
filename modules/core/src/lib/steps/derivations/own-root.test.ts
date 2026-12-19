import { describe, expect, it } from "vitest";
import { AStepper, declareSteps } from "../domains/stepper.js";
import { OK } from "../../domains/protocol.js";
import { DELEGATIONS_READ_ACTION } from "../../domains/authority-types.js";
import { getDefaultWorld } from "../../test/lib.js";
import { TEST_STEP } from "../../test/test-step.js";
import { StepRegistry } from "../pipelines/step-registry.js";
import { stepDeclaration } from "./step-tools.js";
import { ownRootActions } from "./own-root.js";

/** The field of a step's `admitsOwnRoot` that states the reason, which the zod issue for an empty reason names. */
const REASON_FIELD = "because";

/** A stepper with one step a key's own root reaches, and one it doesn't. */
class JoinStepper extends AStepper {
	description = "A step a key calls with its own root, and a step it calls under a delegation.";
	steps = declareSteps({
		redeem: { description: TEST_STEP, gwta: "redeem", admitsOwnRoot: { because: "a key redeems an invite before it holds a delegation" }, action: () => Promise.resolve(OK) },
		post: { description: TEST_STEP, gwta: "post", action: () => Promise.resolve(OK) },
	});
}

describe("the actions a key's own root admits", () => {
	it("are the read of its delegations and the action of each step that admits its own root", async () => {
		const world = getDefaultWorld();
		const stepper = new JoinStepper();
		await stepper.setWorld(world, [stepper]);
		const registry = new StepRegistry([stepper], world);
		const descriptors = registry.list().map(({ descriptor }) => descriptor);
		expect(ownRootActions(descriptors)).toEqual([DELEGATIONS_READ_ACTION, "JoinStepper:redeem"]);
		expect(registry.ownRootActions(), "as the registry's list states them").toEqual(ownRootActions(descriptors));
		expect(registry.list().find(({ descriptor }) => descriptor.stepName === "redeem")?.descriptor.admitsOwnRoot, "the descriptor serves the reason").toEqual({
			because: "a key redeems an invite before it holds a delegation",
		});
	});

	it("are refused for a step that admits its own root without a reason", async () => {
		const world = getDefaultWorld();
		const stepper = new JoinStepper();
		await stepper.setWorld(world, [stepper]);
		const unreasoned = { ...stepper.steps.redeem, admitsOwnRoot: { because: "" } };
		expect(() => stepDeclaration(stepper, "redeem", unreasoned, world)).toThrow(REASON_FIELD);
	});
});
