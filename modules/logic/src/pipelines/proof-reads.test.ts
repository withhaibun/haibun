/**
 * A waypoint's proof reads: a line that runs a step that doesn't declare `read: true`, alone or inside a combinator, is an
 * `impure-proof` finding that names the waypoint and the line, and a run whose waypoints state one doesn't start. A proof whose
 * lines each read passes the check.
 */
import { describe, expect, it } from "vitest";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { providesWaypoints, LINT_FINDING } from "@haibun/core/lib/domains/goal-resolution.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import LogicStepper from "../logic-stepper.js";
import { impureProofs, impureProofsRefusal } from "./proof-reads.js";

const STEPPERS = [Haibun, TestSteps, VariablesStepper, WayfareStepper, LogicStepper];

describe("a waypoint's proof", () => {
	const proofs = (...waypoints: string[]) => [`${FEATURE_HEADING.wayfare}: Proofs`, 'set left to "yes"', ...waypoints].join("\n");
	const READ = 'waypoint Read with variable left is "yes"';

	it("is a finding where a line, alone or inside a combinator, runs a step that isn't a read, so a run doesn't start", async () => {
		const result = await passWithDefaults(proofs(READ, 'waypoint Written with set left to "yes"', 'waypoint Mixed with all of variable left is "yes", set left to "no"'), STEPPERS);
		const steppers = result.world.runtime.steppers ?? [];
		const impure = impureProofs(steppers.filter(providesWaypoints), steppers, result.world);
		expect(impure).toEqual([
			{ kind: LINT_FINDING.IMPURE_PROOF, waypoint: "Written", line: 'set left to "yes"' },
			{ kind: LINT_FINDING.IMPURE_PROOF, waypoint: "Mixed", line: 'set left to "no"' },
		]);
		expect(result.ok).toBe(false);
		expect(result.failure?.error.message).toContain(impureProofsRefusal(impure));
	});

	it("follows a head a proof names into its own proof, and ends where a head repeats", async () => {
		const result = await passWithDefaults(
			proofs(READ, "waypoint Ring with Ring", "waypoint Names with Read", 'waypoint Writes with set left to "no"', "waypoint Inherits with Writes"),
			STEPPERS,
		);
		const steppers = result.world.runtime.steppers ?? [];
		expect(impureProofs(steppers.filter(providesWaypoints), steppers, result.world)).toEqual([
			{ kind: LINT_FINDING.IMPURE_PROOF, waypoint: "Writes", line: 'set left to "no"' },
			{ kind: LINT_FINDING.IMPURE_PROOF, waypoint: "Inherits", line: 'set left to "no"' },
		]);
	});

	it("leaves a line the loaded steppers don't resolve to the waypoint's use, which states the resolution's error", async () => {
		const result = await passWithDefaults(proofs(READ, "waypoint Elsewhere with frobnicate the widget"), STEPPERS);
		const steppers = result.world.runtime.steppers ?? [];
		expect(impureProofs(steppers.filter(providesWaypoints), steppers, result.world)).toEqual([]);
	});

	it("reads a statement whose term holds a comma as one line", async () => {
		expect((await passWithDefaults(proofs(READ, 'waypoint Within with where variable left is "yes", variable left is "yes, still"'), STEPPERS)).ok).toBe(true);
	});

	it("passes where each line reads, so a run starts", async () => {
		expect((await passWithDefaults(proofs(READ), STEPPERS)).ok).toBe(true);
	});
});
