import { describe, it, expect } from "vitest";
import { failWithDefaults, passWithDefaults } from "../lib/test/lib.js";
import TestSteps, { FAILS_STEP_MESSAGE } from "../lib/test/TestSteps.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { WayfareStepper } from "./wayfare-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";
import { wayfareHeading } from "../lib/domains/feature-headings.js";

describe("WayfareStepper runs the steps after an ensure", () => {
	const steppers = [Haibun, VariablesStepper, WayfareStepper, LogicStepper];

	it("should run steps following an immediately satisfied ensure", async () => {
		// Defines "Precondition" wayfare that satisfies "Precondition met"
		const bg = [
			wayfareHeading("Satisfy Precondition"),
			'given pre as "done"',
			'waypoint Precondition met with variable pre is "done"',
			"",
			wayfareHeading("Main Flow"),
			"ensure Precondition met",
			'given ran_steps as "yes"',
			'waypoint Main Flow Done with variable ran_steps is "yes"',
		].join("\n");

		// Scenario that triggers Main Flow
		const scenario = ['given pre as "done"', "ensure Main Flow Done"].join("\n");
		// Note: pre exists to "done" initially, so "ensure Precondition met" should pass immediately and NOT run "Satisfy Precondition".
		// Then it should proceed to 'given ran_steps as "yes"'.

		const feature = { path: "/features/test.feature", content: scenario };

		const result = await passWithDefaults([feature], steppers, undefined, [{ path: "/backgrounds/bg.feature", content: bg }]);

		expect(result.ok).toBe(true);
		// "ensure Main Flow Done" passing implies the waypoint proof "variable ran_steps is 'yes'"
		// held, so the body's binding of `ran_steps` was not skipped.
	});

	it.each(["The table is laid", "A table is laid"])("ensures a waypoint whose name starts with an article: %s", async (name) => {
		const content = [wayfareHeading("Lay the table"), 'given laid as "yes"', `waypoint ${name} with variable laid is "yes"`, `ensure ${name}`].join("\n");
		const result = await passWithDefaults([{ path: "/features/test.feature", content }], steppers);
		expect(result.ok, result.failure?.error.message).toBe(true);
	});

	it("should run steps following a satisfied ensure (when remediation ran)", async () => {
		const bg = [
			wayfareHeading("Satisfy Precondition"),
			'given pre as "done"',
			'waypoint Precondition met with variable pre is "done"',
			"",
			wayfareHeading("Main Flow"),
			"ensure Precondition met",
			'given ran_steps as "yes"',
			'waypoint Main Flow Done with variable ran_steps is "yes"',
		].join("\n");

		// Here 'pre' is NOT set initially.
		// 'ensure Precondition met' should trigger 'Satisfy Precondition'.
		// Then return to 'Main Flow' and run 'given ran_steps as "yes"'.
		const scenario = "ensure Main Flow Done";

		const feature = { path: "/features/test.feature", content: scenario };

		const result = await passWithDefaults([feature], steppers, undefined, [{ path: "/backgrounds/bg.feature", content: bg }]);
		expect(result.ok).toBe(true);
	});

	it("holds where a line of the wayfare fails and the proof then holds, and is refuted with the line's failure where it doesn't", async () => {
		const wayfare = (proof: string) =>
			[wayfareHeading("Lay the table"), 'given laid as "yes"', "fails", `waypoint The table is laid with ${proof}`, "ensure The table is laid"].join("\n");
		const held = await passWithDefaults([{ path: "/features/test.feature", content: wayfare('variable laid is "yes"') }], [...steppers, TestSteps]);
		expect(held.ok, held.failure?.error.message).toBe(true);
		const refuted = await failWithDefaults([{ path: "/features/test.feature", content: wayfare('variable laid is "no"') }], [...steppers, TestSteps]);
		expect(refuted.failure?.error.message).toContain(FAILS_STEP_MESSAGE);
	});
});
