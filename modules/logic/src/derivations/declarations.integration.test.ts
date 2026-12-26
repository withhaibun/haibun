/**
 * One declaration: start-up refuses steppers whose declarations miss a face, repeat a pattern, or state a pattern whose own
 * line parses two ways, and the core steppers with the logic stepper declare each step once with every face.
 */
import { describe, expect, it } from "vitest";
import { AStepper, declareSteps, READING } from "@haibun/core/lib/steps/domains/stepper.js";
import { CONJUNCTION_PATTERN } from "@haibun/core/lib/steps/domains/connectives.js";
import { DOMAIN_CLAUSE } from "@haibun/core/lib/domains/domains.js";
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
import { DUPLICATE_PATTERN, MISSING_PATTERN, PARSES_TWO_WAYS, STRING_PARAMETER } from "./declarations.js";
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
	[
		"a pattern two steps declare",
		[declareSteps({ open: { description: TEST_STEP, gwta: "open {door}", action } }), declareSteps({ unlock: { description: TEST_STEP, gwta: "open {gate}", action } })],
		DUPLICATE_PATTERN,
	],
	[
		"a pattern two steps declare, each as a fallback",
		[
			declareSteps({ open: { description: TEST_STEP, gwta: "open {door: page-locator}", fallback: true, action } }),
			declareSteps({ unlock: { description: TEST_STEP, gwta: "open {gate: page-locator}", fallback: true, action } }),
		],
		DUPLICATE_PATTERN,
	],
	[
		"a pattern whose own line another step's pattern matches as closely",
		[
			declareSteps({ opens: { description: TEST_STEP, gwta: "{door: page-locator} opens", action } }),
			declareSteps({ any: { description: TEST_STEP, gwta: "{what: page-locator} {does: page-locator}", action } }),
		],
		PARSES_TWO_WAYS,
	],
	["a parameter whose domain is string", [declareSteps({ open: { description: TEST_STEP, gwta: "open {door}", action } })], STRING_PARAMETER],
];

describe("one declaration", () => {
	it.each(REFUSED)("start-up refuses %s", (_, declared, finding) => {
		expect(() => refuseDeclarations(declared.map(declaring))).toThrow(finding);
	});

	it("start-up tells a pattern whose place holds a statement from one whose place holds a term, as the two steps of a binding are", () => {
		const binding = declareSteps({
			keep: { description: TEST_STEP, gwta: "keep {name: text} as {value: page-locator}", fallback: true, action },
			keepProducts: { description: TEST_STEP, gwta: `keep {name: text} as {statement: ${DOMAIN_CLAUSE}}`, action },
			rest: { description: TEST_STEP, gwta: "rest", action },
		});
		expect(() => refuseDeclarations([declaring(binding)])).not.toThrow();
	});

	it("start-up reads the line of a connective from a step whose one term is optional, where no step is declared without a term", () => {
		const joined = declareSteps({
			both: { description: TEST_STEP, gwta: CONJUNCTION_PATTERN, action },
			rest: { description: TEST_STEP, gwta: "rest( until {time: text})?", action },
		});
		expect(() => refuseDeclarations([declaring(joined)])).not.toThrow();
	});

	it("start-up admits a pattern two steps declare where one leaves its lines to the other, or one takes them", () => {
		const opens = { description: TEST_STEP, gwta: "open {door: page-locator}", action };
		const steppers = (more: { fallback: true } | { unique: true }) => [declaring(declareSteps({ open: opens })), declaring(declareSteps({ unlock: { ...opens, ...more } }))];
		expect(() => refuseDeclarations(steppers({ fallback: true }))).not.toThrow();
		expect(() => refuseDeclarations(steppers({ unique: true }))).not.toThrow();
	});

	it("start-up holds a reading as a step's functor", () => {
		expect(() =>
			refuseDeclarations([declaring(declareSteps({ never: { description: TEST_STEP, gwta: "never {statement: statement}", reading: READING.notThat } }))]),
		).not.toThrow();
	});

	it("the core steppers with the logic stepper declare each step once with every face, as the logic stepper checks them at start", { timeout: 30_000 }, async () => {
		const result = await passWithDefaults('given started as "yes"', [Haibun, VariablesStepper, NarratorStepper, WayfareStepper, AuthorityStepper, DebuggerStepper, LogicStepper]);
		expect(result.ok, result.failure?.error.message).toBe(true);
	});
});
