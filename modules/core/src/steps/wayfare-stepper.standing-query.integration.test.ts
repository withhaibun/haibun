/**
 * The waypoints of a run as the store holds them: each feature's relations to its waypoints are written into the instance's store and read
 * back for the entries, and a line that applies a waypoint whose proof reads registers the proof as the waypoint's standing query within
 * the line's own call, which its entry links.
 */
import { describe, expect, it } from "vitest";
import { WayfareStepper } from "./wayfare-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import { AStepper, declareSteps, type TFeatureStep } from "../lib/steps/domains/stepper.js";
import { actionOK } from "../lib/domains/util.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { FEATURE_HEADING } from "../lib/domains/feature-headings.js";
import { STANDING_QUERY_LABEL } from "../lib/records/domains/invalidation.js";
import type { TFeatureEntry, TWaypointEntry } from "../lib/domains/goal-resolution.js";
import type { TWorld } from "../lib/actuality/domains/world.js";

/** What the line `read the waypoint entries` read, from the WayfareStepper the steppers hold. */
const read: { waypoints: TWaypointEntry[]; features: TFeatureEntry[] } = { waypoints: [], features: [] };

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
				read.features = await wayfare.featureEntries();
				return actionOK();
			},
		},
	});
}

const BACKGROUND = {
	path: "/backgrounds/door.feature",
	content: [`${FEATURE_HEADING.wayfare}: Open the door`, 'set door to "open"', 'waypoint The door is open with variable door is "open"'].join("\n"),
};

describe("the waypoints of a run, as the store holds them", () => {
	it("read each feature's relations from the store, and register an applied waypoint whose proof reads as its standing query", async () => {
		const features = [
			{ path: "/features/opens.feature", content: ['set door to "open"', "The door is open", "read the waypoint entries"].join("\n") },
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
		const features = [{ path: "/features/opens.feature", content: ['set door to "open"', "The door is open", "read the waypoint entries"].join("\n") }];
		const result = await passWithDefaults(features, [VariablesStepper, WayfareStepper, LogicStepper, EntriesStepper], undefined, [BACKGROUND]);
		expect(result.ok, result.failure?.error.message).toBe(true);
		const [door] = read.waypoints.filter(({ outcome }) => outcome === "The door is open");
		expect(door?.standingQuery?.persistedAs).toBe(STANDING_QUERY_LABEL);
		expect(door?.evaluatedBy, "a standing query no engine evaluated").toBeNull();
	});
});
