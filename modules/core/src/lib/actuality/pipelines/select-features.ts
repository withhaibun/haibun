/**
 * The features an actuality executes, read between Resolve and Execute. Where the caller planned the features to run from their last
 * traces (`featuresToRun`), actuality executes those, in the planned order, and states which stay unrun. A file whose kireji export holds
 * several features is one path, so its features run or stay together.
 */
import type { TWorld } from "../domains/world.js";
import type { TResolvedFeature } from "../../steps/domains/stepper.js";

/** The phase that selects the features an actuality executes. */
export const SELECT_PHASE = "Select";

/** The features of `features` an actuality executes, in order: those `world.runtime.featuresToRun` names, in its order, and every feature
 *  as listed where it is unset. */
export function selectedFeatures(features: readonly TResolvedFeature[], world: TWorld): TResolvedFeature[] {
	const planned = world.runtime.featuresToRun;
	if (planned === undefined) return [...features];
	const left = [...new Set(features.map(({ path }) => path))].filter((path) => !planned.includes(path));
	if (left.length > 0) world.eventLogger.info(`these features stay unrun, since what each read holds as it read it: ${left.join(", ")}`);
	return planned.flatMap((path) => features.filter((feature) => feature.path === path));
}
