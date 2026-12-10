/**
 * One declaration: start-up refuses steppers whose declarations miss a face, repeat a pattern, or state a pattern whose own
 * line parses two ways, and the core steppers with the logic stepper declare each step once with every face.
 */
import { describe, expect, it } from "vitest";
import { AStepper, declareSteps, READING } from "@haibun/core/lib/steps/domains/stepper.js";
import { actionOK } from "@haibun/core/lib/domains/util.js";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import DebuggerStepper from "@haibun/core/steps/debugger-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import NarratorStepper from "@haibun/core/steps/narrator-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { refuseDeclarations } from "../pipelines/registry-reads.js";
import LogicStepper from "../logic-stepper.js";
import { DUPLICATE_PATTERN, MISSING_FUNCTOR, MISSING_PATTERN, PARSES_TWO_WAYS, STRING_PARAMETER } from "./declarations.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";

const action = async () => actionOK();

/** A stepper that declares the steps a case states. */
const declaring = (steps: AStepper["steps"]): AStepper =>
	new (class Declaring extends AStepper {
		description = "Declares the steps a case of the test states.";
		steps = steps;
	})();

const REFUSED: [string, AStepper["steps"][], string][] = [
	["a step without a pattern", [{ open: { action } } as unknown as AStepper["steps"]], MISSING_PATTERN],
	["a step without an action or a reading", [{ open: { gwta: "open the door" } } as unknown as AStepper["steps"]], MISSING_FUNCTOR],
	[
		"a pattern two steps declare",
		[declareSteps({ open: { description: TEST_STEP, gwta: "open {door}", action } }), declareSteps({ unlock: { description: TEST_STEP, gwta: "open {gate}", action } })],
		DUPLICATE_PATTERN,
	],
	[
		"a pattern whose own line parses to another step",
		[
			declareSteps({ open: { description: TEST_STEP, gwta: "open the {door: page-locator}", action } }),
			declareSteps({ any: { description: TEST_STEP, gwta: "open {what: page-locator}", action } }),
		],
		PARSES_TWO_WAYS,
	],
	["a parameter whose domain is string", [declareSteps({ open: { description: TEST_STEP, gwta: "open {door}", action } })], STRING_PARAMETER],
];

describe("one declaration", () => {
	it.each(REFUSED)("start-up refuses %s", (_, declared, finding) => {
		expect(() => refuseDeclarations(declared.map(declaring))).toThrow(finding);
	});

	it("start-up holds a reading as a step's functor", () => {
		expect(() =>
			refuseDeclarations([declaring(declareSteps({ never: { description: TEST_STEP, gwta: "never {statement: statement}", reading: READING.notThat } }))]),
		).not.toThrow();
	});

	it("the core steppers with the logic stepper declare each step once with every face, as the logic stepper checks them at start", { timeout: 30_000 }, async () => {
		const result = await passWithDefaults(`set started to "yes"`, [Haibun, VariablesStepper, NarratorStepper, WayfareStepper, AuthorityStepper, DebuggerStepper, LogicStepper]);
		expect(result.ok, result.failure?.error.message).toBe(true);
	});
});
