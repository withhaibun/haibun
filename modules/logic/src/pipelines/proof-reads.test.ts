/**
 * A waypoint's proof reads: a line that runs a step that doesn't declare `read: true`, alone or inside a combinator, is an
 * `impure-proof` finding that names the waypoint and the line, and a proof whose lines each read passes the check.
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
import { impureProofs } from "./proof-reads.js";

const STEPPERS = [Haibun, TestSteps, VariablesStepper, WayfareStepper, LogicStepper];

describe("a waypoint's proof", () => {
	it("is a finding where a line, alone or inside a combinator, runs a step that isn't a read, and passes where each line reads", async () => {
		const feature = [
			`${FEATURE_HEADING.wayfare}: Proofs`,
			'set left to "yes"',
			'waypoint Read with variable left is "yes"',
			'waypoint Written with set left to "yes"',
			'waypoint Mixed with all of variable left is "yes", set left to "no"',
		].join("\n");
		const result = await passWithDefaults(feature, STEPPERS);
		expect(result.ok).toBe(true);
		const steppers = result.world.runtime.steppers ?? [];
		const providers = steppers.filter(providesWaypoints);
		expect(impureProofs(providers, steppers, result.world)).toEqual([
			{ kind: LINT_FINDING.IMPURE_PROOF, waypoint: "Written", line: 'set left to "yes"' },
			{ kind: LINT_FINDING.IMPURE_PROOF, waypoint: "Mixed", line: 'set left to "no"' },
		]);
	});
});
