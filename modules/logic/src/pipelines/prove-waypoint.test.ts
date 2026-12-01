/**
 * A waypoint's verdict as its proof gives it now, without its wayfare: proved where the proof holds, refuted where it fails, and
 * unknown where this proof leaves it open, such as a waypoint that takes arguments or one that states a wayfare alone. The affordances' entries carry the verdict and why.
 */
import { describe, expect, it } from "vitest";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import type { TApplicableSteps } from "@haibun/core/lib/domains/goal-resolution.js";
import LogicStepper from "../logic-stepper.js";

describe("a waypoint's verdict", () => {
	it("is proved, refuted or unknown as its proof gives it, with why, and leaves its wayfare unrun", async () => {
		const feature = [
			'set opened to "yes"',
			`${FEATURE_HEADING.wayfare}: Verdicts`,
			'waypoint Opened with variable opened is "yes"',
			'waypoint Closed with variable opened is "no"',
			"waypoint Room {n} is lit with variable opened is set",
			"waypoint Elsewhere with frobnicate the widget",
			'set made to "yes"',
			"waypoint Made",
			"set affordances from show the applicable steps",
		].join("\n");
		const result = await passWithDefaults(feature, [Haibun, VariablesStepper, WayfareStepper, LogicStepper]);
		const entries = ((await result.world.shared.get("affordances")) as TApplicableSteps).waypoints;
		const verdicts = Object.fromEntries(entries.map(({ outcome, verdict, error }) => [outcome, { verdict, why: error !== undefined }]));
		expect(verdicts).toEqual({
			Opened: { verdict: VERDICT.proved, why: false },
			Closed: { verdict: VERDICT.refuted, why: true },
			"Room {n} is lit": { verdict: VERDICT.unknown, why: true },
			Elsewhere: { verdict: VERDICT.unknown, why: true },
			Made: { verdict: VERDICT.unknown, why: true },
		});
		expect(await result.world.shared.get("made")).toBeUndefined();
	});
});
