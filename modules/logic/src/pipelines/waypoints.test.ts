/**
 * Waypoints' proofs on the reasoner: a head nested in a proof is a goal of the same session, a head whose proof is refuted is
 * unknown, a head whose proof applies it again through the sessions a step's statements nest is refused as the rules load, and a
 * proof that nests sessions is refused past the bound of nesting.
 */
import { describe, expect, it } from "vitest";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { MAX_NESTED_SESSIONS } from "./waypoints.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const STEPPERS = [Haibun, VariablesStepper, WayfareStepper, LogicStepper];
const passes = async (...lines: string[]) => {
	const result = await passWithDefaults(lines.join("\n"), STEPPERS);
	expect(result.ok, result.failure?.error?.message).toBe(true);
};

describe("waypoints' proofs on the reasoner", () => {
	it("proves a head nested in a proof as a goal of the same session", { timeout: 60_000 }, async () => {
		await passes(
			wayfareHeading("Lay the table"),
			'set table to "laid"',
			'waypoint The table is laid with variable table is "laid"',
			wayfareHeading("Serve dinner"),
			'set served to "yes"',
			"waypoint Dinner is served with The table is laid",
			'set table to "laid"',
			"set dinner from maybe Dinner is served",
			'variable dinner.verdict is "proved"',
		);
	});

	it("leaves a head unknown where it is a line of a proof and its own proof is refuted", { timeout: 60_000 }, async () => {
		await passes(
			wayfareHeading("Open the door"),
			'waypoint The door is open with variable door is "open"',
			wayfareHeading("Enter"),
			"waypoint Entered with The door is open",
			'set door to "shut"',
			"set entered from maybe Entered",
			'variable entered.verdict is "unknown"',
		);
	});

	it("refuses, before actuality starts, a head whose proof applies it again through a step's statements", { timeout: 60_000 }, async () => {
		const result = await passWithDefaults([wayfareHeading("Loop"), "waypoint Loops with didn't didn't Loops"].join("\n"), STEPPERS);
		expect(result.ok).toBe(false);
		expect(result.failure?.error.message).toMatch(/"Loops" \(\S+:2\) applies "Loops"/);
	});

	it("refuses a proof that nests sessions past the bound of nesting", { timeout: 120_000 }, async () => {
		// Each head's proof nests the next of a chain of more heads than the bound, so the bound refuses before the chain's last head.
		const chain = MAX_NESTED_SESSIONS + 2;
		const nests = Array.from({ length: chain }, (_, at) => `waypoint Nest ${at} with ${at === chain - 1 ? "variable nested is set" : `didn't didn't Nest ${at + 1}`}`);
		await passes(wayfareHeading("Nest"), ...nests, "set nested from maybe Nest 0", 'variable nested.verdict is "unknown"', 'matches nested.refusal with "*the bound of nesting*"');
	});
});
