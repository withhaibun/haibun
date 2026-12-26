import { READS_NOTHING_ITSELF } from "../../domains/actions.js";
import { describe, expect, it } from "vitest";
import { AStepper, declareSteps, type IStepperCycles } from "../domains/stepper.js";
import { OK } from "../../domains/protocol.js";
import { getDefaultWorld } from "../../test/lib.js";
import { TEST_STEP } from "../../test/test-step.js";
import { MODIFIER_USE, withModifiers } from "../../domains/modifiers.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { recordChange, relationChange, typeOfChange } from "../domains/contract.js";
import { FORMATS_NOT_NAMED, stepDeclaration } from "./step-tools.js";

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

	it("states the formats a step declares, and refuses formats that a call of the step can't name", async () => {
		const formats = [{ mediaType: MEDIA_TYPE.jsonld }, { mediaType: MEDIA_TYPE.calendar, of: "Event" }];
		class FormattedStepper extends AStepper {
			description = "Two steps that state formats, one of which doesn't take the modifier that names one.";
			steps = declareSteps({
				named: { description: TEST_STEP, gwta: withModifiers("state the record", { as: MODIFIER_USE.optional }), formats, action: () => Promise.resolve(OK) },
				unnamed: { description: TEST_STEP, gwta: "state the thing", formats, action: () => Promise.resolve(OK) },
			});
		}
		const world = getDefaultWorld();
		const stepper = new FormattedStepper();
		await stepper.setWorld(world, [stepper]);
		expect(stepDeclaration(stepper, "named", stepper.steps.named, world).descriptor.formats).toEqual(formats);
		expect(() => stepDeclaration(stepper, "unnamed", stepper.steps.unnamed, world)).toThrow(FORMATS_NOT_NAMED);
	});

	it("states each type its contract names whose records it changes once, and that it changes any type where a parameter or a unit it is given names the type", async () => {
		const changes = [recordChange("Audit"), { persistedAs: "Order", key: "total" }, { persistedAs: "Order", key: "due" }, relationChange("mentions"), typeOfChange("label")];
		class ChangingStepper extends AStepper {
			description = "A step whose contract lists what it changes, and one whose contract lists nothing.";
			steps = declareSteps({
				renew: { description: TEST_STEP, gwta: "renew {label}", contract: { changes }, action: () => Promise.resolve(OK) },
				check: { capability: READS_NOTHING_ITSELF, description: TEST_STEP, gwta: "check", contract: { changes: [] }, action: () => Promise.resolve(OK) },
			});
		}
		const world = getDefaultWorld();
		const stepper = new ChangingStepper();
		await stepper.setWorld(world, [stepper]);
		const changedBy = (key: "renew" | "check") => {
			const { read: _read, ...contract } = stepDeclaration(stepper, key, stepper.steps[key], world).descriptor.contract ?? {};
			return contract;
		};
		expect([changedBy("renew"), changedBy("check")]).toEqual([{ changes: ["Audit", "Order"], changesAnyType: true }, {}]);
	});
});
