/**
 * An actuality given the planned features executes those, in the planned order, and leaves the rest unrun; one without a plan executes
 * every feature as listed.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getDefaultWorld, testWithWorld, warmPipeline } from "../../test/lib.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";

const [FIRST, SECOND, THIRD] = ["/features/first.feature", "/features/second.feature", "/features/third.feature"];
const FEATURES = [FIRST, SECOND, THIRD].map((path) => ({ path, content: 'given done as "yes"' }));

/** The paths of the features an actuality executes, in order, given the planned features where they are stated. */
async function executed(planned?: string[]) {
	const world = getDefaultWorld();
	if (planned !== undefined) world.runtime.featuresToRun = planned;
	const result = await testWithWorld(world, FEATURES, [Haibun, VariablesStepper]);
	return result.featureResults.map(({ path }) => path);
}

beforeAll(warmPipeline);

describe("the features an actuality executes", () => {
	it("executes the planned features in the planned order and leaves the rest unrun", async () => {
		expect(await executed([THIRD, FIRST])).toEqual([THIRD, FIRST]);
	});

	it("executes every feature as listed where the plan is unset", async () => {
		expect(await executed()).toEqual([FIRST, SECOND, THIRD]);
	});
});
