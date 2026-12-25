/** Lines whose statements hold the words or the punctuation of another, each read as the one statement it is written as. */
import { describe, expect, it } from "vitest";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";

const STEPPERS = [Haibun, TestSteps, VariablesStepper, WayfareStepper, LogicStepper];

describe("one parse of a line", () => {
	it("reads a condition whose own words hold a comma to its end", async () => {
		const result = await passWithDefaults('if matching "Haibun-show", show steps then passes', STEPPERS);
		expect(result.ok, result.failure?.error.message).toBe(true);
	});
	it("reads an alternative whose own words hold a comma to its end", async () => {
		const result = await passWithDefaults("fails or at least 1, show steps", STEPPERS);
		expect(result.ok, result.failure?.error.message).toBe(true);
	});
	it("ends an action's quoted value at its quote", async () => {
		const result = await passWithDefaults('if passes then set note to "ready" and passes\nvariable note is "ready"', STEPPERS);
		expect(result.ok, result.failure?.error.message).toBe(true);
	});
});
