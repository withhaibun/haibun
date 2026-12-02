/**
 * The features an actuality executes, read between Resolve and Execute. Where the caller states the features that are current, actuality
 * executes the rest with the features that establish the waypoints they use, in the waypoint graph's order, and states which it leaves.
 * A file whose kireji export holds several features is one path, so its features run or stay together.
 */
import type { TWorld } from "../domains/world.js";
import type { AStepper, TResolvedFeature } from "../../steps/domains/stepper.js";
import { providesWaypoints } from "../../domains/goal-resolution.js";
import { featureWaypoints } from "../derivations/feature-waypoints.js";
import { selectStale, type TFeatureNode } from "../derivations/feature-selection.js";
import { findFeatureStepsFromStatement } from "./resolver.js";

/** The phase that selects the features a run executes. */
export const SELECT_PHASE = "Select";

/** The features of `features` a run executes, in order, where `world.runtime.currentFeatures` states the current ones, and every
 *  feature as listed where it doesn't. */
export function selectedFeatures(features: readonly TResolvedFeature[], steppers: AStepper[], world: TWorld): TResolvedFeature[] {
	const current = world.runtime.currentFeatures;
	if (current === undefined) return [...features];
	const rules = steppers.filter(providesWaypoints).flatMap((stepper) => stepper.waypointRules());
	const resolve = (statement: string, at?: string) => findFeatureStepsFromStatement(statement, steppers, world, at, [0]);
	const paths = [...new Set(features.map(({ path }) => path))];
	const nodes = paths.map((path): TFeatureNode => {
		const found = features.filter((feature) => feature.path === path).map(({ base, featureSteps }) => featureWaypoints(`${base}${path}`, featureSteps, rules, resolve));
		return { path, uses: found.flatMap(({ uses }) => uses), establishes: found.flatMap(({ establishes }) => establishes) };
	});
	const order = selectStale(nodes, new Set(paths.filter((path) => !current.has(path))));
	const left = paths.filter((path) => !order.includes(path));
	if (left.length > 0)
		world.eventLogger.info(
			`these current features stay unrun, since each passed against its present source and establishes only waypoints the features that run leave unused: ${left.join(", ")}`,
		);
	return order.flatMap((path) => features.filter((feature) => feature.path === path));
}
