import { describe, expect, it } from "vitest";
import { AStepper, declareSteps, type IStepperCycles } from "../domains/stepper.js";
import { OK } from "../../domains/protocol.js";
import { getDefaultWorld } from "../../test/lib.js";
import { TEST_STEP } from "../../test/test-step.js";
import { stepDeclaration } from "./step-tools.js";

/** A stepper whose concerns state the action phrase of one of its two steps. */
class PhrasedStepper extends AStepper {
	description = "A step with a declared action phrase, and a step without one.";
	cycles: IStepperCycles = { getConcerns: () => ({ phrases: { archive: "archive the record" } }) };
	steps = declareSteps({
		archive: { description: TEST_STEP, gwta: "archive {id}", action: () => Promise.resolve(OK) },
		purge: { description: TEST_STEP, gwta: "purge {id}", action: () => Promise.resolve(OK) },
	});
}

describe("a step's descriptor", () => {
	it("states the action phrase its stepper's concerns declare for it, and none where they declare none", async () => {
		const world = getDefaultWorld();
		const stepper = new PhrasedStepper();
		await stepper.setWorld(world, [stepper]);
		const phraseOf = (key: "archive" | "purge") => stepDeclaration(stepper, key, stepper.steps[key], world).descriptor.phrase;
		expect([phraseOf("archive"), phraseOf("purge")]).toEqual(["archive the record", undefined]);
	});
});
