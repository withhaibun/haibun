/**
 * A waypoint's verdict as its proof gives it now, without its wayfare: proved where the proof holds, refuted where it fails, and
 * unknown where this proof leaves it open, such as a waypoint that takes arguments or one that states a wayfare alone. The unification's entries carry the verdict and its
 * cause, the features of this actuality, and the chain lint's findings over them.
 */
import { describe, expect, it } from "vitest";
import { failWithDefaults, passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { timeNotStepRefusal } from "@haibun/core/lib/actuality/domains/verification-time.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { CRITERION_CLASS, FEATURE_EVIDENCE, LINT_FINDING, type TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { TEST_CASE_KIND } from "@haibun/core/lib/domains/earl.js";
import { LEVEL_STATUS } from "@haibun/core/lib/actuality/domains/level-status.js";
import { StalenessStepper } from "@haibun/core/lib/records/staleness-stepper.js";
import { STANDING_QUERY_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { DEF_PROTO_OPTIONS } from "@haibun/core/lib/test/lib.js";
import { holdStalenessStore } from "@haibun/core/lib/records/domains/write-queues.js";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import LogicStepper from "../logic-stepper.js";

/** The staleness engine loaded and never ticking, so the unification reads a watched statement before its first evaluation. */
/** States the actuality's store as the staleness engine's, as a store that writes each queue within the transaction of a write does as it opens. */
class EngineStoreStepper extends AStepper {
	description = "States the actuality's own store as the staleness engine's, for a test that watches a statement.";
	steps = declareSteps({});
	async setWorld(world: TWorld, steppers: AStepper[]): Promise<void> {
		await super.setWorld(world, steppers);
		holdStalenessStore(world, { store: world.shared.getStore(), readingKeys: async (within) => ({ value: await within(), readKeys: [] }) });
	}
}

const UNTICKED_ENGINE = { ...DEF_PROTO_OPTIONS, moduleOptions: { ...DEF_PROTO_OPTIONS.moduleOptions, [getStepperOptionName(StalenessStepper, "TICK_MS")]: "0" } };

describe("a waypoint's verdict", () => {
	it("is proved, refuted or unknown as its proof gives it, with its cause, and leaves its wayfare unrun", async () => {
		const feature = [
			'given opened as "yes"',
			`${FEATURE_HEADING.wayfare}: Verdicts`,
			'waypoint Opened with variable opened is "yes"',
			'waypoint Closed with variable opened is "no"',
			"waypoint Room {n} is lit with variable opened is set",
			"waypoint Elsewhere with frobnicate the widget",
			'given made as "yes"',
			"waypoint Made",
			'watch "the door" for variable opened is "yes"',
			"given unification as show unification",
		].join("\n");
		const result = await passWithDefaults(feature, [Haibun, VariablesStepper, WayfareStepper, LogicStepper, StalenessStepper, EngineStoreStepper], UNTICKED_ENGINE);
		expect(result.ok, result.failure?.error.message).toBe(true);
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
		expect(unification.watched, "a watched statement is a term of its own, by the name it is watched as and its line").toMatchObject([
			{ name: "the door", statement: 'variable opened is "yes"', standingQuery: { persistedAs: STANDING_QUERY_LABEL } },
		]);
		const criteria = unification.criteria.map(({ class: stated, kind, name, verdict }) => ({ stated, kind, name, verdict }));
		expect(criteria, "each waypoint and watched statement is a test case of its kind, with its verdict, the store holds no requirement, and a goal isn't a criterion").toEqual([
			...Object.entries(verdicts).map(([name, { verdict }]) => ({ stated: CRITERION_CLASS.testCase, kind: TEST_CASE_KIND.waypoint, name, verdict })),
			{ stated: CRITERION_CLASS.testCase, kind: TEST_CASE_KIND.watchedStatement, name: "the door", verdict: VERDICT.proved },
		]);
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

	it("isn't read as of a time, which names no step of actuality, and the refusal states it", async () => {
		const result = await failWithDefaults('as of "2025-09-10T00:00:00Z", show unification', [Haibun, VariablesStepper, WayfareStepper, LogicStepper]);
		expect(result.failure?.error.message).toContain(timeNotStepRefusal);
	});
});
