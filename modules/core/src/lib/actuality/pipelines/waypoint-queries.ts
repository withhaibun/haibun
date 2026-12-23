/**
 * A waypoint as a standing query (reactive-proof-graph.md, "Standing queries and waypoints"). A line that applies a waypoint whose proof
 * is a statement the read rule accepts registers the proof under the waypoint's outcome as a standing query at the caller's read level,
 * so the staleness engine evaluates the proof again after each write of a record it read, and its EARL assertion states the verdict. A
 * waypoint whose proof isn't a read isn't registered, and the read rule's typed cause states why.
 */
import type { TWorld } from "../domains/world.js";
import { isUnresolved, type AStepper, type TWaypointRule } from "../../steps/domains/stepper.js";
import type { TStatedStatement } from "../../steps/domains/statement-value.js";
import { phraseParts } from "../../steps/domains/phrase.js";
import { readCheck, UNREAD_ISSUE, unreadCause } from "../../steps/derivations/read-statement.js";
import { REFUSAL_CAUSE, type TRefusalCause } from "../../domains/refusal.js";
import { ACCESS_BROADEST_FIRST, AccessQuery, statedLevel } from "../../domains/access-levels.js";
import { writeBound } from "../../domains/capability-context.js";
import { writtenAt } from "../../domains/actions.js";
import { getPersistedDomains } from "../../domains/domains.js";
import type { TIndividualAddress } from "../../domains/references.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { itemAt } from "../../domains/item-at.js";
import type { IQuadStore } from "../../steps/ports.js";
import { pageBound } from "../../steps/domains/quad-types.js";
import { STANDING_QUERY_EDGE, STANDING_QUERY_LABEL, StandingQuerySchema, type TStandingQuery } from "../../records/domains/invalidation.js";
import { declaredWaypointStatement, isWaypointQuery, registeredWaypointQuery, STANDING_QUERY_LEVELS, waypointQueryIdOf } from "../../records/derivations/dependencies.js";
import { referencedNames } from "../../records/domains/unit.js";
import { recordOf } from "../../records/pipelines/record-reads.js";
import { mergeAll } from "../../records/pipelines/write-many.js";
import { runEngineWrite } from "../../records/domains/engine-writes.js";
import { lineOfAst, statementOf } from "../../steps/pipelines/statement-asts.js";
import { heldToDomains } from "./resolver.js";
import type { TWaypointVerdict } from "./prove-waypoint.js";
import { VERDICT, type TVerdict } from "../../domains/protocol.js";

/** The placeholder a refusal of a waypoint's proof names: the proof the waypoint's line states. */
const PROOF = "proof";

/** How a waypoint stands as a standing query: the statement it registers, or the typed cause of a proof that isn't a read. */
export type TWaypointQuery = { readonly statement: TStatedStatement } | { readonly refused: TRefusalCause };

/** Why a waypoint whose proof the read rule would accept isn't watched: it takes arguments, so its proof is a statement only where a
 *  line binds them. A waypoint that states no proof states the read rule's `unproved`. */
export const UNWATCHED_ISSUE = { takesArguments: "takes-arguments" } as const;

/** How `rule` stands as a standing query: its one proof statement where the read rule accepts it, or the typed cause of why it isn't
 *  watched: it takes arguments, it states no proof, or its proof isn't a read. */
export function waypointQuery(world: TWorld, steppers: AStepper[], rule: TWaypointRule): TWaypointQuery {
	if (phraseParts(rule.pattern).length > 0) return { refused: { cause: REFUSAL_CAUSE.invalid, field: PROOF, issue: UNWATCHED_ISSUE.takesArguments } };
	if (rule.proof.length === 0) return { refused: { cause: REFUSAL_CAUSE.invalid, field: PROOF, issue: UNREAD_ISSUE.unproved } };
	const proof = heldToDomains(steppers, rule.proof);
	const unresolved = proof.find(isUnresolved);
	const checked = unresolved === undefined ? readCheck(PROOF, proof) : { unread: { line: unresolved.in, issue: UNREAD_ISSUE.unresolved, path: [PROOF] } };
	if ("unread" in checked) return { refused: unreadCause(checked.unread) };
	const statement = statementOf(itemAt(proof, 0), world.domains);
	return { statement: { statement, line: lineOfAst(world, steppers, statement) } };
}

/** The statement of each rule of `rules` whose proof the read rule accepts, as `waypointQuery` states it. */
export const declaredStatementsOf = (world: TWorld, steppers: AStepper[], rules: readonly TWaypointRule[]): TStatedStatement[] =>
	rules.flatMap((rule) => [waypointQuery(world, steppers, rule)].flatMap((query) => ("statement" in query ? [query.statement] : [])));

/** Whether `world` declares the standing query's type, so its store holds standing queries. */
export const holdsStandingQueries = (world: TWorld): boolean => getPersistedDomains(world.domains).some(({ topology }) => topology.persistedAs === STANDING_QUERY_LABEL);

/** Whether the standing query `held` evaluates `statement`, the statement a waypoint's rule states. */
export const evaluatesStatement = (statement: TStatedStatement, held: Pick<TStandingQuery, "statement">): boolean => declaredWaypointStatement([statement], held) !== undefined;

/** The staleness engine: the stepper that holds the standing queries a store's records are and evaluates one as it is registered.
 *  `holdsStalenessEngine` guards for it among a world's steppers, as `providesWaypoints` does for the waypoints a stepper declares. */
export type TStandingQueryEngine = { readonly evaluateRegisteredQuery: (id: string) => Promise<void> };
export const holdsStalenessEngine = <T>(stepper: T): stepper is T & TStandingQueryEngine =>
	typeof stepper === "object" && stepper !== null && "evaluateRegisteredQuery" in stepper && typeof stepper.evaluateRegisteredQuery === "function";

/** Registers `statement` as the standing query of the waypoint `outcome` at the read level of the call in force, unless `store` holds it
 *  for that statement already, whose evaluation would be the same, then has the staleness `engine` evaluate the query on the path of the call
 *  that registered it, so the line that applies a waypoint reads a verdict rather than an unevaluated query. A world that loads no engine
 *  registers the query as a store that holds none, for the tick of an engine that comes later. */
export async function registerWaypointQuery(
	store: IQuadStore,
	{ outcome, statement, sourcePath }: { outcome: string; statement: TStatedStatement; sourcePath: string | undefined },
	now: Date,
	engine?: TStandingQueryEngine,
): Promise<void> {
	const level = writtenAt(undefined, STANDING_QUERY_LEVELS, writeBound());
	const id = waypointQueryIdOf(outcome, level);
	const held = await recordOf(store, STANDING_QUERY_LABEL, id, AccessQuery.all);
	if (held === undefined || !evaluatesStatement(statement, StandingQuerySchema.parse(held)))
		await runEngineWrite(() => mergeAll(store, [registeredWaypointQuery(outcome, statement, level, now, sourcePath)]));
	await engine?.evaluateRegisteredQuery(id);
}

/** The standing query a waypoint is registered as: its address, the statement it holds, the step record of its last evaluation and the
 *  verdict that evaluation stated, each null before its first. */
export type TWaypointStandingQuery = {
	readonly address: TIndividualAddress;
	readonly statement: TStatedStatement;
	readonly evaluatedBy: string | null;
	readonly verdict: TWaypointVerdict | null;
};

/** A statement a subscriber watches: its standing query as a waypoint's is read, and the name it is watched as. */
export type TWatchedQuery = TWaypointStandingQuery & { readonly name: string };

/** What a view reads of the standing query `vertex` holds as `query`. */
const standingQueryRead = (vertex: Readonly<Record<string, unknown>>, { id, verdict, cause, statement }: TStandingQuery): TWaypointStandingQuery => ({
	address: { persistedAs: STANDING_QUERY_LABEL, id },
	statement,
	evaluatedBy: evaluatedStepOf(vertex[STANDING_QUERY_EDGE.evaluatedBy]),
	verdict: storedVerdict(verdict, cause),
});

/** The statements `watch` registered, among those the call in force reads, in one read of at most `MAX_PAGE_ROWS` standing queries: each
 *  standing query that isn't a waypoint's, with the verdict of its last evaluation. */
export async function watchedQueries(store: IQuadStore): Promise<TWatchedQuery[]> {
	const { vertices } = await store.readRecords({ label: STANDING_QUERY_LABEL, bound: pageBound(MAX_PAGE_ROWS), skipCount: true, accessLevel: AccessQuery.all });
	return vertices.flatMap((vertex) => {
		const query = StandingQuerySchema.parse(vertex);
		return isWaypointQuery(query) ? [] : [{ ...standingQueryRead(vertex, query), name: query.name }];
	});
}

/** The standing query each waypoint of `outcomes` is registered as, by its outcome, among those the call in force reads, in one read of
 *  at most `MAX_PAGE_ROWS` standing queries. A waypoint registered at more than one level is read by its query at the narrowest level the call
 *  reads, whose evaluation read the most. A standing query `watch` registers under a waypoint's outcome isn't the waypoint's. */
export async function waypointQueries(store: IQuadStore, outcomes: readonly string[]): Promise<Map<string, TWaypointStandingQuery>> {
	if (outcomes.length === 0) return new Map();
	const filters = [{ predicate: "name", operator: "in" as const, value: itemAt(outcomes, 0), values: [...new Set(outcomes)] }];
	const { vertices } = await store.readRecords({ label: STANDING_QUERY_LABEL, filters, bound: pageBound(MAX_PAGE_ROWS), skipCount: true, accessLevel: AccessQuery.all });
	const queries = vertices.map((vertex) => ({ vertex, query: StandingQuerySchema.parse(vertex) })).filter(({ query }) => isWaypointQuery(query));
	const placeOf = ({ vertex }: { vertex: Readonly<Record<string, unknown>> }) => ACCESS_BROADEST_FIRST.indexOf(statedLevel(vertex.accessLevel));
	// The query at the narrowest level is last, so the map holds it in place of the others of its outcome.
	queries.sort((one, other) => placeOf(other) - placeOf(one));
	return new Map(queries.map(({ vertex, query }) => [query.name, standingQueryRead(vertex, query)]));
}

/** The verdict a standing query's last evaluation stated, with its cause where it isn't proved, or null before its first. The schema
 *  holds a cause with each verdict other than proved. */
function storedVerdict(verdict: TVerdict | undefined, cause: string | undefined): TWaypointVerdict | null {
	if (verdict === undefined) return null;
	if (verdict === VERDICT.proved) return { verdict };
	if (cause === undefined) throw new Error(`a standing query's record has the verdict ${verdict} but no cause. Every verdict other than proved needs a cause.`);
	return { verdict, cause };
}

/** The step record a standing query's edge to its last evaluation names, null before its first evaluation. */
function evaluatedStepOf(evaluatedBy: unknown): string | null {
	if (evaluatedBy === undefined) return null;
	const named = referencedNames(evaluatedBy);
	if (named.length !== 1)
		throw new Error(`a standing query's record links its last evaluation as ${JSON.stringify(evaluatedBy)}, where a link to exactly one step record is expected`);
	return itemAt(named, 0).id;
}
