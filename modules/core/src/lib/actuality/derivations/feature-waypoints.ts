/**
 * The waypoints a feature reaches, read from its resolved steps before it runs (the waypoint roadmap's L3). A feature `uses` a
 * waypoint its lines ensure or apply, and each waypoint their proofs name, so `uses` is closed over the proofs. A feature `defines` a
 * waypoint whose rule it states, and `establishes` one whose rule it states without a wayfare, a shared rule: its own lines produce the
 * state the proof reads, where a waypoint with a wayfare is produced by that wayfare. A waypoint is keyed by its line as written. An `ensure`
 * whose statement names its waypoint at run time, such as from a variable, can't be followed before the feature runs, and the extraction
 * states it as `unreached` instead of leaving it out.
 */
import { DOMAIN_STATEMENT } from "../../domains/domains.js";
import { WAYPOINT_TERMS } from "../../domains/vocabularies.js";
import { LINT_FINDING, type TLintFinding } from "../../domains/goal-resolution.js";
import type { TQuad } from "../../steps/domains/quad-types.js";
import { READING, type TFeatureStep, type TWaypointRule } from "../../steps/domains/stepper.js";

/** Resolves a statement to its steps, from the path of the feature that states it where it states one. */
export type TResolveStatement = (statement: string, path?: string) => readonly TFeatureStep[];

/** The waypoints a feature reaches, each by its key, and each line whose waypoint is built at run time. */
export type TFeatureWaypoints = { uses: string[]; defines: string[]; establishes: string[]; unreached: string[] };

/** The named graph of the relations of features to waypoints. */
export const FEATURE_WAYPOINTS_GRAPH = "FeatureWaypoints";

type TApplied = { applied: [string, TWaypointRule][]; unreached: string[] };

/** Each waypoint `steps` apply, by its line as written, with its rule, following each statement a step takes into the waypoints it
 *  applies. An `ensure` whose statement resolves to its waypoint only at run time, such as one a variable holds, is unreached. */
function applied(steps: readonly TFeatureStep[], resolve: TResolveStatement): TApplied {
	const found = steps.map((step): TApplied => {
		const { rule, reading } = step.action.step;
		if (rule !== undefined) return { applied: [[step.in, rule]], unreached: [] };
		const values = step.action.stepValuesMap === undefined ? [] : Object.values(step.action.stepValuesMap);
		const statements = values.filter(({ domain }) => domain === DOMAIN_STATEMENT);
		const inner = applied(
			statements.flatMap(({ term }) => resolve(String(term), step.source?.path)),
			resolve,
		);
		return reading === READING.ensure && inner.applied.length === 0 ? { ...inner, unreached: [...inner.unreached, step.in] } : inner;
	});
	return { applied: found.flatMap((one) => one.applied), unreached: found.flatMap((one) => one.unreached) };
}

/** The waypoints a feature at `path` reaches from its resolved `steps`, with `rules` the rules in scope. A head followed once ends a
 *  proof that names it again. */
export function featureWaypoints(path: string, steps: readonly TFeatureStep[], rules: readonly TWaypointRule[], resolve: TResolveStatement): TFeatureWaypoints {
	const uses = new Set<string>();
	const unreached = new Set<string>();
	const followed = new Set<string>();
	const follow = (found: TApplied): void => {
		for (const line of found.unreached) unreached.add(line);
		for (const [key, rule] of found.applied) {
			uses.add(key);
			if (followed.has(rule.head)) continue;
			followed.add(rule.head);
			follow(
				applied(
					rule.proof.flatMap((line) => resolve(line.in, line.source.path)),
					resolve,
				),
			);
		}
	};
	follow(applied(steps, resolve));
	const stated = rules.filter(({ source }) => source.path === path);
	return {
		uses: [...uses],
		defines: stated.map(({ head }) => head),
		establishes: stated.filter(({ shared }) => shared === true).map(({ head }) => head),
		unreached: [...unreached],
	};
}

/** The `unreached-waypoint` finding of each line of the feature at `path` that ensures a waypoint it names at run time. */
export const unreachedWaypoints = (path: string, { unreached }: TFeatureWaypoints): TLintFinding[] =>
	unreached.map((line) => ({ kind: LINT_FINDING.UNREACHED_WAYPOINT, feature: path, line }));

/** The relations of the feature at `path` to its waypoints as quads of the L0 terms, so a rule reads them. */
export const featureWaypointQuads = (path: string, { uses, defines, establishes }: TFeatureWaypoints, timestamp: number): TQuad[] =>
	(
		[
			[WAYPOINT_TERMS.uses, uses],
			[WAYPOINT_TERMS.defines, defines],
			[WAYPOINT_TERMS.establishes, establishes],
		] as const
	).flatMap(([predicate, keys]) => keys.map((object) => ({ subject: path, predicate, object, namedGraph: FEATURE_WAYPOINTS_GRAPH, timestamp })));
