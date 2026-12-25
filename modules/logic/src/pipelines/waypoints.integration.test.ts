/**
 * Waypoints' proofs on the reasoner: an outcome nested in a proof is a goal of the same session, an outcome whose proof is refuted is
 * unknown, an outcome whose proof applies it again through the sessions a step's statements nest is refused as the rules load, and a
 * proof that nests sessions is refused past the bound of nesting. A negation reads a waypoint through its proof alone, and a
 * negation of a waypoint without a proof is refused as the feature loads.
 */
import { describe, expect, it } from "vitest";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { MAX_NESTED_SESSIONS } from "./waypoints.js";
import { proofOnlyRefusal } from "@haibun/core/lib/actuality/pipelines/resolver.js";
import { nestingLimitRefusal } from "../derivations/terms.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";
import { cycleStated } from "@haibun/core/lib/actuality/derivations/feature-waypoints.js";
import { TEST_BASE } from "@haibun/core/lib/test/resolver-features.js";

const STEPPERS = [Haibun, VariablesStepper, WayfareStepper, LogicStepper];
const passes = async (...lines: string[]) => {
	const result = await passWithDefaults(lines.join("\n"), STEPPERS);
	expect(result.ok, result.failure?.error.message).toBe(true);
};

describe("waypoints' proofs on the reasoner", () => {
	it("proves an outcome nested in a proof as a goal of the same session", { timeout: 60_000 }, async () => {
		await passes(
			wayfareHeading("Lay the table"),
			'given table as "laid"',
			'waypoint The table is laid with variable table is "laid"',
			wayfareHeading("Serve dinner"),
			'given served as "yes"',
			"waypoint Dinner is served with The table is laid",
			'given table as "laid"',
			"Dinner is served",
		);
	});

	it("leaves an outcome unknown where it is a line of a proof and its own proof is refuted", { timeout: 60_000 }, async () => {
		await passes(
			wayfareHeading("Open the door"),
			'waypoint The door is open with variable door is "open"',
			wayfareHeading("Enter"),
			"waypoint Entered with The door is open",
			'given door as "shut"',
			"unknown whether Entered",
		);
	});

	it("reads a waypoint under a negation through its proof alone, so its wayfare doesn't run", { timeout: 60_000 }, async () => {
		await passes(
			wayfareHeading("Open the door"),
			'given door as "open"',
			'waypoint The door is open with variable door is "open"',
			'given door as "shut"',
			"not that The door is open",
			'variable door is "shut"',
			"Scenario: An open door",
			'given door as "open"',
			"not that not that The door is open",
		);
	});

	it("refuses, before actuality starts, a negation of a waypoint without a proof", { timeout: 60_000 }, async () => {
		const result = await passWithDefaults([wayfareHeading("Knock"), 'given knocked as "yes"', "waypoint Knocked", "unknown whether not that Knocked"].join("\n"), STEPPERS);
		expect(result.ok).toBe(false);
		expect(result.failure?.error.message).toContain(proofOnlyRefusal("not that Knocked", ["Knocked"]));
		expect(result.featureResults, "no feature starts").toEqual([]);
	});

	it("refuses, before actuality starts, an outcome whose proof applies it again through a step's statements", { timeout: 60_000 }, async () => {
		const result = await passWithDefaults([wayfareHeading("Loop"), "waypoint Loops with not that not that Loops"].join("\n"), STEPPERS);
		expect(result.ok).toBe(false);
		const loop = { outcome: "Loops", source: { path: `${TEST_BASE}/features/test`, lineNumber: 2 } };
		expect(result.failure?.error.message).toContain(cycleStated([loop, loop]));
	});

	it("refuses a proof that nests sessions past the bound of nesting", { timeout: 120_000 }, async () => {
		// Each outcome's proof nests the next of a chain of more outcomes than the bound, so the bound refuses before the chain's last outcome.
		const chain = MAX_NESTED_SESSIONS + 2;
		const nests = Array.from({ length: chain }, (_, at) => `waypoint Nest ${at} with ${at === chain - 1 ? "variable nested is set" : `not that not that Nest ${at + 1}`}`);
		const result = await passWithDefaults([wayfareHeading("Nest"), ...nests, "Nest 0"].join("\n"), STEPPERS);
		expect(result.ok).toBe(false);
		expect(result.failure?.error.message).toContain(nestingLimitRefusal(`Nest ${MAX_NESTED_SESSIONS}`, VERDICT.unknown, String(MAX_NESTED_SESSIONS)));
	});
});
