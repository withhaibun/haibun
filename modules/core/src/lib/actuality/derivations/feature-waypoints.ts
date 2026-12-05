/**
 * The waypoints a feature reaches, read from its resolved steps before it runs (the waypoint roadmap's L3). A feature `uses` a
 * waypoint its lines ensure or apply, and each waypoint their proofs name, so `uses` is closed over the proofs. A feature `defines` a
 * waypoint whose rule it states, and `establishes` one whose rule it states without a wayfare: its own lines produce the state the
 * proof reads, where a waypoint with a wayfare is produced by that wayfare. A waypoint is keyed by its line as written. An `ensure`
 * whose statement names its waypoint at run time, such as from a variable, can't be followed before the feature runs, and the extraction
 * states it as `unreached` instead of leaving it out. A waypoint whose proof or wayfare applies itself again, directly or through other
 * waypoints, states a cycle, which the rules' load refuses with a remedy that opens the source link of the cycle's declaration.
 */
import { WAYPOINT_TERMS } from "../../domains/vocabularies.js";
import { LINT_FINDING, type TLintFinding } from "../../domains/goal-resolution.js";
import { itemAt, valueAt } from "../../domains/item-at.js";
import { typeCollectionRemedy } from "../../domains/typed-links.js";
import { SAVED_WAYPOINT_LABEL } from "../../domains/saved-waypoint.js";
import type { TDeclaredLine, TSourceLink } from "../../domains/source-link.js";
import { OPEN_DECLARATION, type TRemedy, type TRpcRefusal } from "../../transport/domains/rpc-wire.js";
import type { TQuad } from "../../steps/domains/quad-types.js";
import { READING, ruleStatedAt, type TFeatureStep, type TWaypointRule } from "../../steps/domains/stepper.js";
import { stepStatements } from "../../steps/derivations/statement-ast.js";
import type { TWorld } from "../domains/world.js";

/** Resolves a statement to its steps, from the path of the feature that states it where it states one. */
export type TResolveStatement = (statement: string, path?: string) => readonly TFeatureStep[];

/** The waypoints a feature reaches, each by its key, and each line whose waypoint is built at run time. */
export type TFeatureWaypoints = { uses: string[]; defines: string[]; establishes: string[]; unreached: string[] };

/** The named graph of the relations of features to waypoints. */
export const FEATURE_WAYPOINTS_GRAPH = "FeatureWaypoints";

type TApplied = { applied: [string, TWaypointRule][]; unreached: string[] };
type TDomains = TWorld["domains"];

/** Each waypoint `steps` apply, by its line as written, with its rule, following each statement a step takes into the waypoints it
 *  applies. An `ensure` whose statement resolves to its waypoint only at run time, such as one a variable holds, is unreached. */
function applied(steps: readonly TFeatureStep[], resolve: TResolveStatement, domains: TDomains): TApplied {
	const found = steps.map((step): TApplied => {
		const { rule, reading } = step.action.step;
		if (rule !== undefined) return { applied: [[step.in, rule]], unreached: [] };
		const inner = applied(
			stepStatements(step, domains).flatMap((statement) => resolve(statement, step.source?.path)),
			resolve,
			domains,
		);
		return reading === READING.ensure && inner.applied.length === 0 ? { ...inner, unreached: [...inner.unreached, step.in] } : inner;
	});
	return { applied: found.flatMap((one) => one.applied), unreached: found.flatMap((one) => one.unreached) };
}

/** The waypoints a feature at `path` reaches from its resolved `steps`, with `rules` the rules in scope. A head followed once ends a
 *  proof that names it again. */
export function featureWaypoints(path: string, steps: readonly TFeatureStep[], rules: readonly TWaypointRule[], resolve: TResolveStatement, domains: TDomains): TFeatureWaypoints {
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
					domains,
				),
			);
		}
	};
	follow(applied(steps, resolve, domains));
	const stated = rules.filter(({ source }) => source.path === path);
	return {
		uses: [...uses],
		defines: stated.map(({ head }) => head),
		establishes: stated.filter(({ wayfare }) => wayfare.length === 0).map(({ head }) => head),
		unreached: [...unreached],
	};
}

/** Each cycle among `rules`, the rules of one scope: a waypoint whose proof or wayfare applies a waypoint that applies it again,
 *  directly or through others, as the rules in order from the first a search reaches. Proving or running a waypoint of a cycle applies
 *  it again below itself, so the rules that state one are refused as they load. */
// U-DECISION: a cycle is read between heads, so a waypoint that applies its own head with other arguments is refused as well,
// since a head doesn't state a measure that decreases. An edge is a line of a proof or of a wayfare, as the keys of the applications
// above a line hold both, and a statement a line nests is followed through the domains that hold statements.
export function waypointCycles(rules: readonly TWaypointRule[], resolve: TResolveStatement, domains: TDomains): TWaypointRule[][] {
	const byHead = new Map(rules.map((rule) => [rule.head, rule]));
	const appliedBy = new Map(
		rules.map(({ head, proof, wayfare }) => {
			const lines = [...proof, ...wayfare].flatMap((line) => resolve(line.in, line.source.path));
			return [head, [...new Set(applied(lines, resolve, domains).applied.map(([, rule]) => rule.head))]];
		}),
	);
	const cycles: TWaypointRule[][] = [];
	const searched = new Set<string>();
	const search = (head: string, above: readonly string[]): void => {
		const at = above.indexOf(head);
		if (at !== -1) cycles.push(above.slice(at).map((one) => valueAt(byHead, one, "a cycle's waypoint")));
		if (at !== -1 || searched.has(head)) return;
		for (const next of valueAt(appliedBy, head, "the waypoints a rule applies")) search(next, [...above, head]);
		searched.add(head);
	};
	for (const { head } of rules) search(head, []);
	return cycles;
}

/** Returns the source link of a line of a source file, or undefined where a package doesn't hold the file. */
export type TLinkLine = (line: TDeclaredLine) => TSourceLink | undefined;

// U-DECISION: a rule's line links its file through `link`, so the remedy names the package and the path from its repository's top
// under the base SOURCE_BASES states, as a step's definition links its source. A saved waypoint doesn't state a line, so a cycle of
// saved waypoints alone opens the collection that lists them.
/** The remedy of a refusal of `rules`: the source link of the first rule whose line `link` links, the collection of saved waypoints
 *  where only a saved rule is among them, or undefined where `link` doesn't link a rule's line. */
function cycleRemedy(rules: readonly TWaypointRule[], link: TLinkLine): TRemedy | undefined {
	for (const { source } of rules) {
		const linked = source.lineNumber === undefined ? undefined : link({ path: source.path, lineNumber: source.lineNumber });
		if (linked !== undefined) return { do: OPEN_DECLARATION, source: linked };
	}
	return rules.some(({ saved }) => saved) ? typeCollectionRemedy(SAVED_WAYPOINT_LABEL) : undefined;
}

/** The refusal of the rules that state `cycles`: each cycle by its waypoints and where each is stated, and the remedy that opens the
 *  first declaration of the cycles that `link` links. */
export function waypointCycleRefusal(cycles: readonly (readonly TWaypointRule[])[], link: TLinkLine): TRpcRefusal {
	const stated = cycles.map((cycle) => [...cycle, itemAt(cycle, 0)].map((rule) => `"${rule.head}" (${ruleStatedAt(rule)})`).join(" applies "));
	const error = `Waypoint cycle: ${stated.join("; ")}. Proving a waypoint of a cycle applies it again below itself. Remove the line of a proof or a wayfare that applies the next waypoint, or state the lines both waypoints read as a waypoint of their own.`;
	const remedy = cycleRemedy(cycles.flat(), link);
	return remedy === undefined ? { error } : { error, remedy };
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
