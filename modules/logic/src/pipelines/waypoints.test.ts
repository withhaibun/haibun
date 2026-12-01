/**
 * Waypoints' proofs on the reasoner: a head nested in a proof is a goal of the same session, a head whose proof is refuted is
 * unknown, a head applied again below itself is unknown within a session and across the sessions a step's statements nest, and a proof
 * that nests sessions without repeating a head is refused past the bound of nesting.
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

	it("leaves a head unknown where its proof applies it again below itself in the same session", { timeout: 60_000 }, async () => {
		await passes(wayfareHeading("Recurse"), "waypoint Recursion with Recursion", "set recursed from maybe Recursion", 'variable recursed.verdict is "unknown"');
	});

	it("leaves a head unknown where a step's statements in its proof apply it again, across the sessions they nest", { timeout: 60_000 }, async () => {
		await passes(wayfareHeading("Loop"), "waypoint Loops with didn't didn't Loops", "set looped from maybe Loops", 'variable looped.verdict is "unknown"');
	});

	it("refuses a proof that nests sessions past the bound of nesting without repeating a head", { timeout: 120_000 }, async () => {
		// Each head's proof nests the next of a ring of more heads than the bound, so the bound refuses before a head repeats, and the proof reads.
		const ring = MAX_NESTED_SESSIONS + 2;
		const nests = Array.from({ length: ring }, (_, at) => `waypoint Nest ${at} with didn't didn't Nest ${(at + 1) % ring}`);
		await passes(wayfareHeading("Nest"), ...nests, "set nested from maybe Nest 0", 'variable nested.verdict is "unknown"', 'matches nested.refusal with "*the bound of nesting*"');
	});
});
