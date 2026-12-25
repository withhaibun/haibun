/** Lines whose statements hold the words or the punctuation of another, each read as the one statement it is written as. */
import { describe, expect, it } from "vitest";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";
import { TEST_BASE } from "@haibun/core/lib/test/resolver-features.js";
import { boundAgainRefusal } from "@haibun/core/lib/steps/derivations/block-names.js";
import { unquotedTextRefusal } from "@haibun/core/lib/steps/domains/binding.js";
import { failWithDefaults, passWithDefaults } from "@haibun/core/lib/test/lib.js";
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
		const result = await passWithDefaults(`if passes then given note as "ready" and passes\nvariable note is "ready"`, STEPPERS);
		expect(result.ok, result.failure?.error.message).toBe(true);
	});
	it("reads a statement after a binding's quoted value as another statement, and refuses a value that isn't one term", async () => {
		const joined = await passWithDefaults(`given note as "ready" and passes\nvariable note is "ready"`, STEPPERS);
		expect(joined.ok, joined.failure?.error.message).toBe(true);
		const refused = await failWithDefaults('given note as "ready", passes', STEPPERS);
		expect(refused.failure?.error.message).toContain(unquotedTextRefusal('"ready", passes'));
	});
});

describe("a name's one value in a block", () => {
	const FIRST = 'given note as "ready"';
	const PATH = "/features/test.feature";
	/** The refusal, which names the first binding at `lineNumber` of the feature a test actuality runs under its own base. */
	const again = (lineNumber: number) => boundAgainRefusal("note", { in: FIRST, source: { path: `${TEST_BASE}${PATH}`, lineNumber } });
	it.each([
		{ where: "the lines before a scenario", lines: [FIRST, "given note as 2"] },
		{ where: "a line that states the same value", lines: [FIRST, FIRST] },
		{ where: "a statement of a conditional", lines: [FIRST, "if passes then given note as 2"] },
		{ where: "a conjunct", lines: [FIRST, "passes and given note as 2"] },
	])("is refused another in $where", async ({ lines }) => {
		const refused = await failWithDefaults([{ path: PATH, content: lines.join("\n") }], STEPPERS);
		expect(refused.failure?.error.message).toContain(again(1));
	});

	it("is refused another in one wayfare", async () => {
		const lines = [wayfareHeading("Make a note"), FIRST, "given note as 2", "waypoint a note is made", "", "a note is made"];
		const refused = await failWithDefaults([{ path: PATH, content: lines.join("\n") }], STEPPERS);
		expect(refused.failure?.error.message).toContain(again(2));
	});

	it("is another in a scenario or a wayfare of its own, which the lines after it read", async () => {
		const lines = [
			FIRST,
			"Scenario: A second note",
			"given note as 2",
			"variable note is 2",
			wayfareHeading("Make a note"),
			"given note as 3",
			"waypoint a note is made",
			"",
			"a note is made",
			"variable note is 3",
		];
		const result = await passWithDefaults(lines.join("\n"), STEPPERS);
		expect(result.ok, result.failure?.error.message).toBe(true);
	});
});
