/**
 * A waypoint's verdict as its proof gives it now, without its wayfare: proved where the proof holds, refuted where it fails, and
 * unknown where this proof leaves it open, such as a waypoint that takes arguments or one that states a wayfare alone. The unification's entries carry the verdict and its
 * cause, the features of this actuality, and the chain lint's findings over them.
 */
import { describe, expect, it } from "vitest";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { FEATURE_EVIDENCE, LINT_FINDING, type TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { LEVEL_STATUS } from "@haibun/core/lib/actuality/domains/level-status.js";
import LogicStepper from "../logic-stepper.js";

describe("a waypoint's verdict", () => {
	it("is proved, refuted or unknown as its proof gives it, with its cause, and leaves its wayfare unrun", async () => {
		const feature = [
			'set opened to "yes"',
			`${FEATURE_HEADING.wayfare}: Verdicts`,
			'waypoint Opened with variable opened is "yes"',
			'waypoint Closed with variable opened is "no"',
			"waypoint Room {n} is lit with variable opened is set",
			"waypoint Elsewhere with frobnicate the widget",
			'set made to "yes"',
			"waypoint Made",
			"set unification from show unification",
		].join("\n");
		const result = await passWithDefaults(feature, [Haibun, VariablesStepper, WayfareStepper, LogicStepper]);
		const unification = (await result.world.shared.get("unification")) as TUnification;
		const verdicts = Object.fromEntries(unification.waypoints.map((entry) => [entry.outcome, { verdict: entry.verdict, why: "cause" in entry }]));
		expect(verdicts).toEqual({
			Opened: { verdict: VERDICT.proved, why: false },
			Closed: { verdict: VERDICT.refuted, why: true },
			"Room {n} is lit": { verdict: VERDICT.unknown, why: true },
			Elsewhere: { verdict: VERDICT.unknown, why: true },
			Made: { verdict: VERDICT.unknown, why: true },
		});
		expect(await result.world.shared.get("made")).toBeUndefined();
		const [entry] = unification.features;
		expect(entry, "the feature states the waypoints it establishes, those it states without a wayfare").toMatchObject({
			status: LEVEL_STATUS.running,
			evidence: FEATURE_EVIDENCE.none,
			uses: [],
			establishes: ["Opened", "Closed", "Room {n} is lit", "Elsewhere"],
		});
		const chain = unification.findings.flatMap((found) =>
			found.kind === LINT_FINDING.UNUSED_WAYPOINT ? [found.waypoint] : found.kind === LINT_FINDING.FEATURE_WITHOUT_EVIDENCE ? [found.feature] : [],
		);
		expect(chain, "no feature uses a waypoint the feature states, and the running feature has no recorded verdict").toEqual([
			"Opened",
			"Closed",
			"Room {n} is lit",
			"Elsewhere",
			"Made",
			entry?.path,
		]);
	});
});
