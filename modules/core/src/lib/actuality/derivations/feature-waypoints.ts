/**
 * The waypoints a feature reaches, read from its resolved steps before it runs (the waypoint roadmap's L3). A feature `uses` a
 * waypoint its lines ensure or apply, and each waypoint their proofs name, so `uses` is closed over the proofs. A feature `defines` a
 * waypoint whose rule it states, and `establishes` one whose rule it states without a wayfare: its own lines produce the state the
 * proof reads, where a waypoint with a wayfare is produced by that wayfare. A waypoint is keyed by its line as written. An `ensure`
 * whose statement isn't a waypoint's outcome fails where it runs, and the extraction states it as `unreached`. A waypoint whose proof or wayfare applies itself again, directly or through other
 * waypoints, states a cycle, which the rules' load refuses with a remedy that opens the source link of the cycle's declaration.
 */
import { waypointTestCase } from "../../domains/earl.js";
import { VERDICT } from "../../domains/protocol.js";
import { LINT_FINDING, type TLintFinding } from "../../domains/goal-resolution.js";
import { itemAt, valueAt } from "../../domains/item-at.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { instructed } from "../../domains/refusal-terms.js";
import { SAVED_DECLARATION_LABEL } from "../../domains/saved-declaration.js";
import type { TDeclaredLine, TSourceLink } from "../../domains/source-link.js";
import { OPEN_DECLARATION, type TRemedy, type TRpcRefusal } from "../../transport/domains/rpc-wire.js";
import { NODE_KEY, type TNode } from "../../records/domains/unit.js";
import { FEATURE_WAYPOINTS_LABEL, FEATURE_WAYPOINTS_LEVEL, type TFeatureWaypointsRecord } from "../domains/feature-waypoints.js";
import { stepMethodName } from "../../steps/domains/step-method.js";
import { READING, ruleStatedAt, type TFeatureStep, type TWaypointRule } from "../../steps/domains/stepper.js";

/** The waypoints a feature reaches, each by its key, the outcome of each waypoint it uses, and each line that ensures a statement that isn't a
 *  waypoint's outcome. */
export type TFeatureWaypoints = { uses: string[]; outcomes: string[]; defines: string[]; establishes: string[]; unreached: string[] };

type TApplied = { applied: [string, TWaypointRule][]; unreached: string[] };

/** Each waypoint `steps` apply, by its line as written, with its rule, following the parsed steps of each statement a step takes into
 *  the waypoints it applies. An `ensure` whose statement doesn't apply a waypoint is unreached. */
export function applied(steps: readonly TFeatureStep[]): TApplied {
	const found = steps.map((step): TApplied => {
		const { rule, reading } = step.action.step;
		if (rule !== undefined) return { applied: [[step.in, rule]], unreached: [] };
		const inner = applied([...step.statements.values()].flat());
		return reading === READING.ensure && inner.applied.length === 0 ? { ...inner, unreached: [...inner.unreached, step.in] } : inner;
	});
	return { applied: found.flatMap((one) => one.applied), unreached: found.flatMap((one) => one.unreached) };
}

/** Each step `steps` state, with those of the statements they nest and of the proof and the wayfare of each waypoint they
 *  apply, directly or through others. */
export function reachedSteps(steps: readonly TFeatureStep[]): TFeatureStep[] {
	const followed = new Set<string>();
	const follow = (lines: readonly TFeatureStep[]): TFeatureStep[] =>
		lines.flatMap((line) => {
			const nested = [line, ...follow([...line.statements.values()].flat())];
			const { rule } = line.action.step;
			if (rule === undefined || followed.has(rule.outcome)) return nested;
			followed.add(rule.outcome);
			return [...nested, ...follow([...rule.proof, ...rule.wayfare])];
		});
	return follow(steps);
}

/** The method of each step `steps` reach. */
export const statedSteps = (steps: readonly TFeatureStep[]): ReadonlySet<string> =>
	new Set(reachedSteps(steps).map(({ action }) => stepMethodName(action.stepperName, action.actionName)));

/** The waypoints a feature at `path` reaches from its resolved `steps`, with `rules` the rules in scope. An outcome followed once ends a
 *  proof that names it again. */
export function featureWaypoints(path: string, steps: readonly TFeatureStep[], rules: readonly TWaypointRule[]): TFeatureWaypoints {
	const uses = new Set<string>();
	const unreached = new Set<string>();
	const followed = new Set<string>();
	const follow = (found: TApplied): void => {
		for (const line of found.unreached) unreached.add(line);
		for (const [key, rule] of found.applied) {
			uses.add(key);
			if (followed.has(rule.outcome)) continue;
			followed.add(rule.outcome);
			follow(applied(rule.proof));
		}
	};
	follow(applied(steps));
	const stated = rules.filter(({ source }) => source.path === path);
	return {
		uses: [...uses],
		outcomes: [...followed],
		defines: stated.map(({ outcome }) => outcome),
		establishes: stated.filter(({ wayfare }) => wayfare.length === 0).map(({ outcome }) => outcome),
		unreached: [...unreached],
	};
}

/** Each cycle among `rules`, the rules of one scope: a waypoint whose proof or wayfare applies a waypoint that applies it again,
 *  directly or through others, as the rules in order from the first a search reaches. Proving or running a waypoint of a cycle applies
 *  it again below itself, so the rules that state one are refused as they load. */
// U-DECISION: a cycle is read between outcomes, so a waypoint that applies its own outcome with other arguments is refused as well,
// since an outcome doesn't state a measure that decreases. An edge is a line of a proof or of a wayfare, as the keys of the applications
// above a line hold both, and a statement a line nests is followed through the steps it parsed to.
export function waypointCycles(rules: readonly TWaypointRule[]): TWaypointRule[][] {
	const byOutcome = new Map(rules.map((rule) => [rule.outcome, rule]));
	const appliedBy = new Map(rules.map(({ outcome, proof, wayfare }) => [outcome, [...new Set(applied([...proof, ...wayfare]).applied.map(([, rule]) => rule.outcome))]]));
	const cycles: TWaypointRule[][] = [];
	const searched = new Set<string>();
	const search = (outcome: string, above: readonly string[]): void => {
		const at = above.indexOf(outcome);
		if (at !== -1) cycles.push(above.slice(at).map((one) => valueAt(byOutcome, one, "a cycle's waypoint")));
		if (at !== -1 || searched.has(outcome)) return;
		for (const next of valueAt(appliedBy, outcome, "the waypoints a rule applies")) search(next, [...above, outcome]);
		searched.add(outcome);
	};
	for (const { outcome } of rules) search(outcome, []);
	return cycles;
}

/** Returns the source link of a line of a source file, or undefined where a package doesn't hold the file. */
export type TLinkLine = (line: TDeclaredLine) => TSourceLink | undefined;

// U-DECISION: a rule's line links its file through `link`, so the remedy names the package and the path from its repository's top
// under the base SOURCE_BASES states, as a step's definition links its source. A saved waypoint doesn't state a line, so a cycle of
// saved waypoints alone opens the collection that lists them.
/** The remedy of a refusal of `rules`: the source link of the first rule whose line `link` links, the collection of saved waypoints
 *  where only a saved rule is among them, or the instruction to correct what they state where `link` doesn't link a rule's line. */
export function rulesRemedy(rules: readonly TWaypointRule[], link: TLinkLine): TRemedy {
	for (const { source } of rules) {
		const linked = source.lineNumber === undefined ? undefined : link({ path: source.path, lineNumber: source.lineNumber });
		if (linked !== undefined) return { do: OPEN_DECLARATION, source: linked };
	}
	return rules.some(({ savedUnder }) => savedUnder !== undefined)
		? typeCollectionRemedy(SAVED_DECLARATION_LABEL)
		: instructed(`correct what is stated at ${rules.map(ruleStatedAt).join(", ")}`);
}

/** The statement of a cycle of waypoints: each waypoint of it with where it is stated, each applying the next. */
export const cycleStated = (cycle: readonly Pick<TWaypointRule, "outcome" | "source">[]): string =>
	cycle.map((rule) => `"${rule.outcome}" (${ruleStatedAt(rule)})`).join(" applies ");

/** The refusal of the rules that state `cycles`: each cycle by its waypoints and where each is stated, and the remedy that opens the
 *  first declaration of the cycles that `link` links. */
export function waypointCycleRefusal(cycles: readonly (readonly TWaypointRule[])[], link: TLinkLine): TRpcRefusal {
	const stated = cycles.map((cycle) => cycleStated([...cycle, itemAt(cycle, 0)]));
	const error = `Waypoint cycle: ${stated.join("; ")}. Proving a waypoint of a cycle applies it again below itself. Remove the line of a proof or a wayfare that applies the next waypoint, or state the lines both waypoints read as a waypoint of their own.`;
	return { error, remedy: rulesRemedy(cycles.flat(), link), verdict: VERDICT.refuted };
}

/** The `unreached-waypoint` finding of each line of the feature at `path` that ensures a statement that isn't a waypoint's outcome. */
export const unreachedWaypoints = (path: string, { unreached }: TFeatureWaypoints): TLintFinding[] =>
	unreached.map((line) => ({ kind: LINT_FINDING.UNREACHED_WAYPOINT, feature: path, line }));

/** The id of the test case of each waypoint `outcomes` names. */
const testCasesOf = (outcomes: readonly string[]): string[] => outcomes.map((outcome) => waypointTestCase(outcome).id);

/** The record of the relations of the feature `feature` names to its waypoints, written at `generatedAtTime`: the test case of each waypoint
 *  it uses, each it defines and each it establishes. */
export const featureWaypointsNode = (
	feature: { path: string; name: string; sourcePath: string | undefined },
	{ outcomes, defines, establishes }: TFeatureWaypoints,
	generatedAtTime: string,
): TNode => ({
	[NODE_KEY.type]: FEATURE_WAYPOINTS_LABEL,
	id: feature.path,
	name: feature.name,
	...(feature.sourcePath === undefined ? {} : { sourcePath: feature.sourcePath }),
	uses: testCasesOf(outcomes),
	defines: testCasesOf(defines),
	establishes: testCasesOf(establishes),
	generatedAtTime,
	accessLevel: FEATURE_WAYPOINTS_LEVEL,
});

const FEATURE_WAYPOINTS_RELATIONS = ["name", "sourcePath", "uses", "defines", "establishes"] as const;
/** Whether `record`, a record the store holds, states the relations `node` states, so a write of `node` changes no relation. */
export const holdsRelationsOf = (record: TFeatureWaypointsRecord, node: TFeatureWaypointsRecord): boolean =>
	FEATURE_WAYPOINTS_RELATIONS.every((key) => JSON.stringify(record[key]) === JSON.stringify(node[key]));
