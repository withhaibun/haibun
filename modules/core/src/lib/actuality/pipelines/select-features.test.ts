/**
 * A run given the current features executes the stale ones with the features that establish the waypoints they use, in the
 * waypoint graph's order, and leaves an independent current feature unrun; a run without them executes every feature as listed. A
 * feature that ensures a waypoint is listed after the feature that states its rule, which the resolver reads first. The shelf holds
 * what one feature places for the next, as a store does, since a feature's variables end with it.
 */
import { describe, expect, it } from "vitest";
import { getDefaultWorld, testWithWorld } from "../../test/lib.js";
import { FEATURE_HEADING } from "../../domains/feature-headings.js";
import { OK } from "../../domains/protocol.js";
import { actionNotOK } from "../../domains/util.js";
import { AStepper, declareSteps } from "../../steps/domains/stepper.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import WayfareStepper from "../../../steps/wayfare-stepper.js";

/** Holds what a feature places, for the features after it. */
class Shelf extends AStepper {
	description = "Holds what a feature places, for the features after it";
	private held = new Set<string>();
	steps = declareSteps({
		place: {
			description: "Places a thing on the shelf.",
			gwta: "place {thing}",
			action: ({ thing }) => {
				this.held.add(String(thing));
				return Promise.resolve(OK);
			},
		},
		holds: {
			description: "Reads whether the shelf holds a thing.",
			gwta: "{thing} is on the shelf",
			contract: { read: true },
			readsAt: "private",
			action: ({ thing }) => Promise.resolve(this.held.has(String(thing)) ? OK : actionNotOK(`${String(thing)} isn't on the shelf`)),
		},
	});
}

const USER = "/features/user.feature";
const MAKER = "/features/maker.feature";
const FREE = "/features/free.feature";
const FEATURES = [
	{ path: FREE, content: 'set free to "yes"' },
	{ path: MAKER, content: ['place "made"', `${FEATURE_HEADING.wayfare}: Made`, 'waypoint Made with "made" is on the shelf'].join("\n") },
	{ path: USER, content: "ensure Made" },
];

/** Each feature a run executes, in order, with whether it passed, given the current features where they are stated. */
async function executed(current?: string[]) {
	const world = getDefaultWorld();
	if (current !== undefined) world.runtime.currentFeatures = new Set(current);
	const result = await testWithWorld(world, FEATURES, [Haibun, VariablesStepper, WayfareStepper, Shelf]);
	return result.featureResults.map(({ path, ok }) => [path, ok]);
}

describe("the features a run executes", () => {
	it("executes a stale feature after the current feature that establishes the waypoint it uses, and leaves an independent one", async () => {
		expect(await executed([MAKER, FREE])).toEqual([
			[MAKER, true],
			[USER, true],
		]);
	});

	it("resolves a feature that ensures a shared waypoint a feature listed after it states, and runs the establisher first", async () => {
		const world = getDefaultWorld();
		world.runtime.currentFeatures = new Set([FREE]);
		const [free, maker, user] = FEATURES;
		const result = await testWithWorld(
			world,
			[user, free, maker].flatMap((feature) => (feature === undefined ? [] : [feature])),
			[Haibun, VariablesStepper, WayfareStepper, Shelf],
		);
		expect(result.failure?.error.message).toBeUndefined();
		expect(result.featureResults.map(({ path }) => path)).toEqual([MAKER, USER]);
	});

	it("executes every feature as listed where the current features aren't stated", async () => {
		expect(await executed()).toEqual([
			[FREE, true],
			[MAKER, true],
			[USER, true],
		]);
	});
});
