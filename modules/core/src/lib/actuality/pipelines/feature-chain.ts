/**
 * The chain of an actuality's features and the waypoints they reach, as the affordances state it (the waypoint roadmap's L6): the
 * waypoints each feature reaches as it loads, each feature's entry with its status as actuality's levels or the last recorded actuality
 * state it, and the chain lint's findings, each linked to its declaration through the declared sources actuality holds.
 */
import type { TFeatureEntry, TLintFinding } from "../../domains/goal-resolution.js";
import type { TResolvedFeature, TWaypointRule } from "../../steps/domains/stepper.js";
import type { TWorld } from "../domains/world.js";
import { featureWaypoints, type TFeatureWaypoints, type TResolveStatement } from "../derivations/feature-waypoints.js";
import { chainFindings, establishersOf, featureEntry, usersOf } from "../derivations/chain-lint.js";
import { isLevelEnd } from "../machines/actuality.js";
import { featureNameOf } from "./executor.js";
import { declaredLineLink } from "./waypoint-cycles.js";

// U-DECISION: an `hbn:establishes` edge goes from a feature to a waypoint it states without a wayfare, as L3's relation states, and a
// waypoint with a wayfare is established by its own wayfare, which `unestablished-waypoint` reads.
/** A feature of this actuality as it loaded, with the waypoints it reaches. */
export type TFeatureReach = { feature: TResolvedFeature; waypoints: TFeatureWaypoints };

/** The waypoints `feature` reaches, with `rules` the rules in its scope, and each line of a proof resolved by `resolve`. */
export const featureReach = (feature: TResolvedFeature, rules: readonly TWaypointRule[], resolve: TResolveStatement): TFeatureReach => ({
	feature,
	waypoints: featureWaypoints(feature.base + feature.path, feature.featureSteps, rules, resolve),
});

/** Each feature of `reached` with its status, read from its level in `world`'s actuality or from the trace of the last recorded actuality,
 *  the waypoints it uses and establishes, and the source link of its file where a package holds it. */
export function featureEntries(world: TWorld, reached: readonly TFeatureReach[]): TFeatureEntry[] {
	const { runtime } = world;
	const levels = runtime.actuality.state.get().features;
	const link = declaredLineLink(world);
	return reached.map(({ feature, waypoints }) => {
		const name = featureNameOf(feature);
		const level = levels.find((one) => one.path === feature.path && one.name === name);
		const declaration = link({ path: feature.base + feature.path, lineNumber: 1 });
		const trace = runtime.featureTraces?.find((one) => one.path === feature.path);
		const status = level === undefined ? undefined : { status: level.status, ended: isLevelEnd(level.status) };
		return featureEntry({ path: feature.path, name }, waypoints, status, trace, declaration === undefined ? null : declaration);
	});
}

/** The path of each feature of `features` that uses the waypoint whose outcome is `outcome`, and of each that establishes it. */
export const waypointRelations = (features: readonly TFeatureEntry[], outcome: string): { usedBy: string[]; establishedBy: string[] } => ({
	usedBy: usersOf(features, outcome),
	establishedBy: establishersOf(features, outcome),
});

/** The chain lint's findings over `features` and `rules`, the rules of every scope, each linked through the declared sources `world` holds. */
export const chainLint = (world: TWorld, features: readonly TFeatureEntry[], rules: readonly TWaypointRule[]): TLintFinding[] =>
	chainFindings(features, rules, declaredLineLink(world));
