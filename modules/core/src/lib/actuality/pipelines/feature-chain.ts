/**
 * The chain of an actuality's features and the waypoints they reach, as the affordances state it (the waypoint roadmap's L6): the record
 * of the waypoints each feature reaches as it loads, each feature's entry from that record with its status as actuality's levels or the
 * last recorded actuality state it, and the chain lint's findings, each linked to its declaration through the declared sources actuality
 * holds.
 */
import { waypointOutcomeOf } from "../../domains/earl.js";
import type { TFeatureEntry, TLintFinding } from "../../domains/goal-resolution.js";
import type { AStepper, TFeatureStep, TResolvedFeature, TWaypointRule } from "../../steps/domains/stepper.js";
import type { TWorld } from "../domains/world.js";
import type { TNode } from "../../records/domains/unit.js";
import { FEATURE_WAYPOINTS_LABEL, FeatureWaypointsSchema, type TFeatureWaypointsRecord } from "../domains/feature-waypoints.js";
import { featureWaypoints, featureWaypointsNode, holdsRelationsOf, reachedSteps, statedSteps, unreachedWaypoints } from "../derivations/feature-waypoints.js";
import { actionsRequired, stepRequirements, widening } from "../../domains/actions.js";
import { admitApart, inCall, mayRun } from "../../domains/capability-context.js";
import { refusalError } from "../../transport/domains/rpc-wire.js";
import type { IQuadStore } from "../../steps/ports.js";
import { AccessQuery } from "../../domains/access-levels.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { readUpTo } from "../../records/pipelines/record-reads.js";
import { mergeAll } from "../../records/pipelines/write-many.js";
import { chainFindings, establishersOf, featureEntry, unusedSteps, usersOf } from "../derivations/chain-lint.js";
import { isLevelEnd } from "../machines/actuality.js";
import { featureNameOf } from "./executor.js";
import { declaredLineLink, declaredPathOf } from "./waypoint-cycles.js";

// U-DECISION: an `hbn:establishes` edge goes from a feature to a waypoint it states without a wayfare, as L3's relation states, and a
// waypoint with a wayfare is established by its own wayfare, which `unestablished-waypoint` reads.
/** The record of the waypoints `feature` reaches, with `rules` the rules in its scope, written at `generatedAtTime`, and the finding of each of its
 *  lines that ensures a statement that isn't a waypoint's outcome. The record states the source of the feature's file where `world`'s declared
 *  sources name it. */
function featureReach(world: TWorld, feature: TResolvedFeature, rules: readonly TWaypointRule[], generatedAtTime: string): { record: TNode; unreached: TLintFinding[] } {
	const file = feature.base + feature.path;
	const sourcePath = declaredPathOf(world, { path: file });
	const reached = featureWaypoints(file, feature.featureSteps, rules);
	return {
		record: featureWaypointsNode({ path: feature.path, name: featureNameOf(feature), sourcePath }, reached, generatedAtTime),
		unreached: unreachedWaypoints(feature.path, reached),
	};
}

/** What the lines of an actuality's features reach: the record of the waypoints each feature reaches, the finding of each line that ensures a statement
 *  that isn't a waypoint's outcome, and the method of each step the lines and the waypoints they apply state. */
export type TFeaturesReach = { records: readonly TNode[]; unreached: readonly TLintFinding[]; stated: ReadonlySet<string> };

/** What the lines of `features` reach, with `rulesOf` the rules in a feature's scope, its records written at `generatedAtTime`. */
export function featuresReach(
	world: TWorld,
	features: readonly TResolvedFeature[],
	rulesOf: (feature: TResolvedFeature) => readonly TWaypointRule[],
	generatedAtTime: string,
): TFeaturesReach {
	const each = features.map((feature) => featureReach(world, feature, rulesOf(feature), generatedAtTime));
	return {
		records: each.map(({ record }) => record),
		unreached: each.flatMap(({ unreached }) => unreached),
		stated: statedSteps(features.flatMap(({ featureSteps }) => featureSteps)),
	};
}

/** Each feature of `records`, the records of the features' waypoints, with its status, read from its level in `world`'s actuality or from
 *  the trace of the last recorded actuality, why it ran or didn't, the waypoints it uses and establishes, and the source link of its file where a package
 *  holds it. */
export function featureEntries(world: TWorld, records: readonly TFeatureWaypointsRecord[]): TFeatureEntry[] {
	const { runtime } = world;
	const levels = runtime.actuality.state.get().features;
	return records.map(({ id: path, name, sourcePath, uses, establishes }) => {
		const level = levels.find((one) => one.path === path && one.name === name);
		const declaration = sourcePath === undefined ? undefined : runtime.declaredSources?.linkOf(sourcePath);
		const trace = runtime.featureTraces?.find((one) => one.path === path);
		const status = level === undefined ? undefined : { status: level.status, ended: isLevelEnd(level.status) };
		const cause = runtime.featureCauses?.[path];
		const reached = { uses: uses.map(waypointOutcomeOf), establishes: establishes.map(waypointOutcomeOf) };
		return featureEntry({ path, name }, reached, status, trace, cause === undefined ? null : cause, declaration === undefined ? null : declaration);
	});
}

/** The path of each feature of `features` that uses the waypoint whose outcome is `outcome`, and of each that establishes it. */
export const waypointRelations = (features: readonly TFeatureEntry[], outcome: string): { usedBy: string[]; establishedBy: string[] } => ({
	usedBy: usersOf(features, outcome),
	establishedBy: establishersOf(features, outcome),
});

/** The chain lint's findings over `features` and `rules`, the rules of every scope, each linked through the declared sources `world` holds,
 *  over what the lines of this actuality's features reach, and over the steps `steppers` declare. */
export const chainLint = (
	world: TWorld,
	features: readonly TFeatureEntry[],
	rules: readonly TWaypointRule[],
	steppers: readonly AStepper[],
	{ unreached, stated }: TFeaturesReach,
): TLintFinding[] => [...chainFindings(features, rules, declaredLineLink(world)), ...unreached, ...unusedSteps(steppers, stated)];

/** The records of the features' waypoints `store` holds, within one bounded read. */
export const heldFeatureWaypoints = async (store: IQuadStore): Promise<TFeatureWaypointsRecord[]> =>
	(await readUpTo(store, { label: FEATURE_WAYPOINTS_LABEL, accessLevel: AccessQuery.all }, MAX_PAGE_ROWS)).map((record) => FeatureWaypointsSchema.parse(record));

/** Writes each of `nodes`, the records of the features' waypoints, whose relations `store` doesn't hold, within one bounded read of the
 *  records it holds. */
export async function writeUnheldFeatureWaypoints(store: IQuadStore, nodes: readonly TNode[]): Promise<void> {
	const held = new Map((await heldFeatureWaypoints(store)).map((record) => [record.id, record]));
	const unheld = nodes.filter((node) => {
		const record = held.get(String(node.id));
		return record === undefined || !holdsRelationsOf(record, FeatureWaypointsSchema.parse(node));
	});
	await mergeAll(store, unheld);
}

// C-DECISION: a saved line runs with the actions of whoever states its waypoint's outcome, so its writer holds each action that the line requires, and a save doesn't give its writer an action.
// It runs apart from the statement that saves it, so an action that a person confirms for that statement refuses the save as it refuses the start of a process.
/** Throws the refusal of the first action that the call in force lacks of those that `lines`, the statements they nest and the waypoints they apply require, or
 *  that a person confirms before the call takes it. */
export function refuseLinesBeyondCaller(lines: readonly TFeatureStep[]): void {
	for (const { action } of reachedSteps(lines)) {
		const requirements = stepRequirements(action.stepperName, action.actionName, action.step);
		const lacked = mayRun(inCall(), requirements);
		if (lacked !== undefined) throw refusalError(widening(lacked));
		admitApart("a saved declaration", actionsRequired(requirements));
	}
}
