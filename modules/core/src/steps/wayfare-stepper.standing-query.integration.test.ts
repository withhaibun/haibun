/**
 * The waypoints of a run as the store holds them: each feature's relations to its waypoints are written into the instance's store and read
 * back for the entries, and a line that applies a waypoint whose proof reads registers the proof as the waypoint's standing query within
 * the line's own call, which its entry links.
 */
import { describe, expect, it } from "vitest";
import { WayfareStepper } from "./wayfare-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import { AStepper, declareSteps, type TFeatureStep } from "../lib/steps/domains/stepper.js";
import { actionOK, getStepperOptionName } from "../lib/domains/util.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { DEF_PROTO_OPTIONS, passWithDefaults } from "../lib/test/lib.js";
import { StalenessStepper } from "../lib/records/staleness-stepper.js";
import { holdStalenessStore } from "../lib/records/domains/write-queues.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { FEATURE_HEADING } from "../lib/domains/feature-headings.js";
import { STANDING_QUERY_LABEL } from "../lib/records/domains/invalidation.js";
import Haibun from "./haibun-stepper.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM } from "../lib/steps/domains/waypoint-call.js";
import { callStatedStepFrom } from "../lib/steps/pipelines/call-step.js";
import { RUN_AUTHORITY, runAsInstance, runAuthorizedWith } from "../lib/domains/capability-context.js";
import { VERDICT } from "../lib/domains/protocol.js";
import { waypointAssertions } from "../lib/domains/earl.js";
import { writeEarlAssertions } from "../lib/records/pipelines/earl-assertions.js";
import { Access } from "../lib/domains/resources.js";
import { AccessQuery } from "../lib/domains/access-levels.js";
import { recordOf } from "../lib/records/pipelines/record-reads.js";
import { waypointQueryIdOf } from "../lib/records/derivations/dependencies.js";
import type { TFeatureEntry, TWaypointEntry } from "../lib/domains/goal-resolution.js";
import type { TProtoOptions, TWorld } from "../lib/actuality/domains/world.js";

/** What the line `read the waypoint entries` read, from the WayfareStepper the steppers hold, with the line that read it. */
const read: { waypoints: TWaypointEntry[]; features: TFeatureEntry[]; by?: { wayfare: WayfareStepper; featureStep: TFeatureStep } } = { waypoints: [], features: [] };

/** The staleness engine loaded but never ticking, so a standing query's verdict can only come from the call that registered it. */
const UNTICKED_ENGINE: TProtoOptions = { ...DEF_PROTO_OPTIONS, moduleOptions: { ...DEF_PROTO_OPTIONS.moduleOptions, [getStepperOptionName(StalenessStepper, "TICK_MS")]: "0" } };

/** The assertor of the test's own EARL assertions of a waypoint's test case. */
const ASSERTOR = { id: "urn:haibun:test:asserter", name: "the test's asserter" };

/** A step that reads the WayfareStepper's entries as the affordances snapshot reads them. */
class EntriesStepper extends AStepper {
	private wayfare: WayfareStepper | undefined;
	async setWorld(world: TWorld, steppers: AStepper[]): Promise<void> {
		await super.setWorld(world, steppers);
		this.wayfare = steppers.find((stepper): stepper is WayfareStepper => stepper instanceof WayfareStepper);
	}
	description = "A step that reads the waypoint and feature entries, for a test of what the store holds of them.";
	steps = declareSteps({
		entries: {
			description: TEST_STEP,
			exact: "read the waypoint entries",
			action: async (_args: unknown, featureStep: TFeatureStep) => {
				const wayfare = this.wayfare;
				if (wayfare === undefined) throw new Error("the steppers don't hold the WayfareStepper");
				read.waypoints = await wayfare.waypointEntries(featureStep);
				read.by = { wayfare, featureStep };
				read.features = await wayfare.featureEntries();
				return actionOK();
			},
		},
	});
}

const BACKGROUND = {
	path: "/backgrounds/door.feature",
	content: [`${FEATURE_HEADING.wayfare}: Open the door`, 'given door as "open"', 'waypoint The door is open with variable door is "open"'].join("\n"),
};

describe("the waypoints of a run, as the store holds them", () => {
	it("read each feature's relations from the store, and register an applied waypoint whose proof reads as its standing query", async () => {
		const features = [
			{ path: "/features/opens.feature", content: ['given door as "open"', "The door is open", "read the waypoint entries"].join("\n") },
			{ path: "/features/unused.feature", content: "read the waypoint entries" },
		];
		const result = await passWithDefaults(features, [VariablesStepper, WayfareStepper, LogicStepper, EntriesStepper], undefined, [BACKGROUND]);
		expect(result.ok, result.failure?.error.message).toBe(true);
		expect(
			read.features.map(({ path, uses }) => ({ path, uses })),
			"each feature's relations, written as its feature started and read from the store",
		).toEqual(
			expect.arrayContaining([
				{ path: "/features/opens.feature", uses: ["The door is open"] },
				{ path: "/features/unused.feature", uses: [] },
			]),
		);
		const [door] = read.waypoints.filter(({ outcome }) => outcome === "The door is open");
		expect(door?.usedBy).toEqual(["/features/opens.feature"]);
		expect(door?.readRefusal, "its proof reads").toBeNull();
		expect(door?.standingQuery, "the standing query the second feature's store doesn't hold, since its store opens apart").toBeNull();
	});

	it("link the standing query an applied waypoint is registered as in the feature that applied it", async () => {
		const features = [{ path: "/features/opens.feature", content: ['given door as "open"', "The door is open", "read the waypoint entries"].join("\n") }];
		const result = await passWithDefaults(features, [VariablesStepper, WayfareStepper, LogicStepper, EntriesStepper], undefined, [BACKGROUND]);
		expect(result.ok, result.failure?.error.message).toBe(true);
		const [door] = read.waypoints.filter(({ outcome }) => outcome === "The door is open");
		expect(door?.standingQuery?.persistedAs).toBe(STANDING_QUERY_LABEL);
		expect(door?.evaluatedBy, "a standing query no engine evaluated").toBeNull();
	});

	it("read a waypoint's verdict as the latest EARL assertion of its test case, not the assertion before it", async () => {
		const features = [{ path: "/features/opens.feature", content: ['given door as "open"', "The door is open", "read the waypoint entries"].join("\n") }];
		const result = await passWithDefaults(features, [VariablesStepper, WayfareStepper, LogicStepper, EntriesStepper], undefined, [BACKGROUND]);
		expect(result.ok, result.failure?.error.message).toBe(true);
		const { world } = result;
		// Two assertions of the waypoint's test case, the earlier proved and the later refuted, at their own times.
		const asserted: readonly [string, typeof VERDICT.proved | typeof VERDICT.refuted, string][] = [
			["2026-07-01T00:00:00.000Z", VERDICT.proved, "the proof held"],
			["2026-07-02T00:00:00.000Z", VERDICT.refuted, "the door was shut"],
		];
		for (const [at, verdict, info] of asserted)
			await runAsInstance(() =>
				writeEarlAssertions(
					world.shared.getStore(),
					waypointAssertions(
						ASSERTOR,
						{ id: `the run at ${at}` },
						{ step: `assert-${at}`, outcome: "The door is open", verdict, info, used: [], accessLevel: Access.private, testCaseLevel: Access.private },
					),
					at,
				),
			);
		const reading = read.by;
		if (reading === undefined) throw new Error("the feature didn't read the entries, so nothing reads them again");
		read.waypoints = await reading.wayfare.waypointEntries(reading.featureStep);
		const [door] = read.waypoints.filter(({ outcome }) => outcome === "The door is open");
		expect(door?.verdict, "the verdict the later assertion states").toBe(VERDICT.refuted);
		expect(door?.verdict === VERDICT.refuted ? door.cause : undefined, "the cause its result states").toBe("the door was shut");
	});

	it("register the standing query of a waypoint that a call of ensure by name proves, within a caller's call, as a page's call does", async () => {
		const features = [{ path: "/features/opens.feature", content: 'given door as "open"' }];
		const result = await passWithDefaults(features, [Haibun, VariablesStepper, WayfareStepper, LogicStepper], undefined, [BACKGROUND]);
		expect(result.ok, result.failure?.error.message).toBe(true);
		const { world } = result;
		const steppers = world.runtime.steppers ?? [];
		const { result: called } = await runAuthorizedWith(RUN_AUTHORITY, () =>
			callStatedStepFrom({ getWorld: () => world, steppers }, WAYPOINT_ENSURE_METHOD, { [WAYPOINT_OUTCOME_PARAM]: { waypoint: "The door is open", params: {} } }),
		);
		expect(called.ok, called.ok ? undefined : called.errorMessage).toBe(true);
		const held = await recordOf(world.shared.getStore(), STANDING_QUERY_LABEL, waypointQueryIdOf("The door is open", Access.private), AccessQuery.all);
		expect(held, "the registration the call wrote on the engine's path").toMatchObject({ name: "The door is open" });
	});

	it("state the verdict of the standing query a call of ensure registers, as that call registers it, with the engine unticked", async () => {
		const features = [{ path: "/features/opens.feature", content: 'given door as "open"' }];
		const result = await passWithDefaults(features, [Haibun, VariablesStepper, WayfareStepper, LogicStepper, StalenessStepper], UNTICKED_ENGINE, [BACKGROUND]);
		expect(result.ok, result.failure?.error.message).toBe(true);
		const { world } = result;
		// The store these waypoints register into states itself as the engine's store, as a store that writes each queue within the
		// transaction of a write does as it opens.
		holdStalenessStore(world, { store: world.shared.getStore(), readingKeys: async (within) => ({ value: await within(), readKeys: [] }) });
		const steppers = world.runtime.steppers ?? [];
		const { result: called } = await runAuthorizedWith(RUN_AUTHORITY, () =>
			callStatedStepFrom({ getWorld: () => world, steppers }, WAYPOINT_ENSURE_METHOD, { [WAYPOINT_OUTCOME_PARAM]: { waypoint: "The door is open", params: {} } }),
		);
		expect(called.ok, called.ok ? undefined : called.errorMessage).toBe(true);
		const held = await recordOf(world.shared.getStore(), STANDING_QUERY_LABEL, waypointQueryIdOf("The door is open", Access.private), AccessQuery.all);
		expect(held, "the first verdict, which the registering call evaluated rather than a tick").toMatchObject({ name: "The door is open", verdict: VERDICT.proved });
	});
});
