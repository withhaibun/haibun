/**
 * A waypoint as a standing query (reactive-proof-graph.md, "Standing queries and waypoints"). A line that applies a waypoint whose proof
 * is a statement the read rule accepts registers the proof under the waypoint's outcome as a standing query at the caller's read level,
 * so the staleness engine evaluates the proof again after each write of a record it read, and its EARL assertion states the verdict. A
 * waypoint whose proof isn't a read isn't registered, and the read rule's typed cause states why.
 */
import type { TWorld } from "../domains/world.js";
import { recordTime } from "../domains/record-time.js";
import { isUnresolved, type AStepper, type TWaypointRule } from "../../steps/domains/stepper.js";
import type { TStatedStatement } from "../../steps/domains/statement-value.js";
import { phraseParts } from "../../steps/domains/phrase.js";
import { readCheck, UNREAD_ISSUE, unreadCause } from "../../steps/derivations/read-statement.js";
import { REFUSAL_CAUSE, type TRefusalCause } from "../../domains/refusal.js";
import { ACCESS_BROADEST_FIRST, AccessQuery, statedLevel, visibilityOf } from "../../domains/access-levels.js";
import { callReadLevelOf, returnedLevel, runReadingAt } from "../../domains/capability-context.js";
import type { TIndividualAddress } from "../../domains/references.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { itemAt } from "../../domains/item-at.js";
import type { IQuadStore } from "../../steps/ports.js";
import { pageBound } from "../../steps/domains/quad-types.js";
import { STANDING_QUERY_EDGE, STANDING_QUERY_LABEL, StandingQuerySchema, type TStandingQuery } from "../../records/domains/invalidation.js";
import { declaredWaypointStatement, isWaypointQuery, registeredWaypointQuery, STANDING_QUERY_LEVELS, waypointQueryIdOf } from "../../records/derivations/dependencies.js";
import { referencedNames } from "../../records/domains/unit.js";
import { readUpTo, recordOf } from "../../records/pipelines/record-reads.js";
import { mergeAll } from "../../records/pipelines/write-many.js";
import { runEngineWrite } from "../../records/domains/engine-writes.js";
import { StatementLines, statementOf } from "../../steps/pipelines/statement-asts.js";
import { heldToDomains } from "./resolver.js";
import { declaredPathOf } from "./waypoint-cycles.js";
import type { TWaypointVerdict } from "./prove-waypoint.js";
import { VERDICT, type TVerdict } from "../../domains/protocol.js";

/** The placeholder a refusal of a waypoint's proof names: the proof the waypoint's line states. */
const PROOF = "proof";

/** How a waypoint stands as a standing query: the statement it registers, or the typed cause of a proof that isn't a read. */
export type TWaypointQuery = { readonly statement: TStatedStatement } | { readonly refused: TRefusalCause };

/** Why a waypoint whose proof the read rule would accept isn't watched: it takes arguments, so its proof is a statement only where a
 *  line binds them. A waypoint that states no proof states the read rule's `unproved`. */
export const UNWATCHED_ISSUE = { takesArguments: "takes-arguments" } as const;

/** The staleness engine: the stepper that holds the standing queries a store's records are and evaluates one as it is registered.
 *  `holdsStalenessEngine` guards for it among a world's steppers, as `providesWaypoints` does for the waypoints a stepper declares. */
type TStandingQueryEngine = { readonly evaluateRegisteredQuery: (id: string) => Promise<void> };
const holdsStalenessEngine = <T>(stepper: T): stepper is T & TStandingQueryEngine =>
	typeof stepper === "object" && stepper !== null && "evaluateRegisteredQuery" in stepper && typeof stepper.evaluateRegisteredQuery === "function";

/** Whether the standing query `held` evaluates `statement`, the statement a waypoint's rule states. */
const evaluatesStatement = (statement: TStatedStatement, held: Pick<TStandingQuery, "statement">): boolean => declaredWaypointStatement([statement], held) !== undefined;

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

/** The statements `watch` registered, among those the call in force reads, up to `MAX_PAGE_ROWS` standing queries, past which it throws: each
 *  standing query that isn't a waypoint's, with the verdict of its last evaluation. */
export async function watchedQueries(store: IQuadStore): Promise<TWatchedQuery[]> {
	const vertices = await readUpTo(store, { label: STANDING_QUERY_LABEL, accessLevel: AccessQuery.all }, MAX_PAGE_ROWS);
	return vertices.flatMap((vertex) => {
		const query = StandingQuerySchema.parse(vertex);
		return isWaypointQuery(query) ? [] : [{ ...standingQueryRead(vertex, query), name: query.name }];
	});
}

/** A waypoint's rule with the standing query it is registered as, null where the store holds none that evaluates the statement the rule states, and the typed cause of a proof
 *  that isn't watched, null where it is. */
export type TStandingWaypoint = { readonly rule: TWaypointRule; readonly registered: TWaypointStandingQuery | null; readonly refused: TRefusalCause | null };

/** The standing queries of the waypoints the steppers of one world declare, in the world's store. */
export class WaypointQueries {
	constructor(
		private readonly world: TWorld,
		private readonly steppers: AStepper[],
	) {}

	/** How `rule` stands as a standing query: its one proof statement where the read rule accepts it, or the typed cause of why it isn't
	 *  watched: it takes arguments, it states no proof, or its proof isn't a read. */
	queryOf(rule: TWaypointRule): TWaypointQuery {
		if (phraseParts(rule.pattern).length > 0) return { refused: { cause: REFUSAL_CAUSE.invalid, field: PROOF, issue: UNWATCHED_ISSUE.takesArguments } };
		if (rule.proof.length === 0) return { refused: { cause: REFUSAL_CAUSE.invalid, field: PROOF, issue: UNREAD_ISSUE.unproved } };
		const proof = heldToDomains(this.steppers, rule.proof);
		const unresolved = proof.find(isUnresolved);
		const checked = unresolved === undefined ? readCheck(PROOF, proof) : { unread: { line: unresolved.in, issue: UNREAD_ISSUE.unresolved, path: [PROOF] } };
		if ("unread" in checked) return { refused: unreadCause(checked.unread) };
		return { statement: new StatementLines(this.world, this.steppers).stated(statementOf(itemAt(proof, 0), this.world.domains)) };
	}

	/** The statement of each rule of `rules` whose proof the read rule accepts. */
	statementsOf(rules: readonly TWaypointRule[]): TStatedStatement[] {
		return rules.map((rule) => this.queryOf(rule)).flatMap((query) => ("statement" in query ? [query.statement] : []));
	}

	/** Registers the waypoint of `rule`, where its proof reads, as a standing query at the level up to which the call in force is returned a value (`returnedLevel`), unless the store holds
	 *  it for that statement already, whose evaluation would be the same. The staleness engine among the steppers then evaluates the query on the
	 *  path of the call that registered it, so the line that applies a waypoint reads a verdict rather than an unevaluated query. A world that
	 *  loads no engine registers the query for the tick of an engine that comes later. */
	async register(rule: TWaypointRule): Promise<void> {
		const query = this.queryOf(rule);
		if ("refused" in query) return;
		const { world } = this;
		const store = world.shared.getStore();
		const level = returnedLevel(callReadLevelOf(STANDING_QUERY_LEVELS));
		const id = waypointQueryIdOf(rule.outcome, level);
		const held = await recordOf(store, STANDING_QUERY_LABEL, id, AccessQuery.all);
		if (held === undefined || !evaluatesStatement(query.statement, StandingQuerySchema.parse(held))) {
			const registered = registeredWaypointQuery(rule.outcome, query.statement, level, new Date(recordTime(world)), declaredPathOf(world, rule.source));
			// The query states a line of the library and nothing the call read, so a call that names the confidential records it reads writes it as a reader at that level does.
			await runReadingAt(visibilityOf(level), () => runEngineWrite(() => mergeAll(store, [registered])));
		}
		await this.steppers.find(holdsStalenessEngine)?.evaluateRegisteredQuery(id);
	}

	/** Each rule of `rules` as it stands in the store. A standing query whose statement a rule doesn't state isn't that rule's, so its verdict
	 *  isn't read as the rule's. */
	async standing(rules: readonly TWaypointRule[]): Promise<TStandingWaypoint[]> {
		const held = await this.registeredFor(rules.map(({ outcome }) => outcome));
		return rules.map((rule) => {
			const query = this.queryOf(rule);
			if ("refused" in query) return { rule, registered: null, refused: query.refused };
			const registered = held.get(rule.outcome);
			return { rule, registered: registered !== undefined && evaluatesStatement(query.statement, registered) ? registered : null, refused: null };
		});
	}

	/** The standing query each waypoint of `outcomes` is registered as, by its outcome, among those the call in force reads, in one read of
	 *  at most `MAX_PAGE_ROWS` standing queries. A waypoint registered at more than one level is read by its query at the narrowest level the call
	 *  reads, whose evaluation read the most. A standing query `watch` registers under a waypoint's outcome isn't the waypoint's. */
	private async registeredFor(outcomes: readonly string[]): Promise<Map<string, TWaypointStandingQuery>> {
		if (outcomes.length === 0) return new Map();
		const filters = [{ predicate: "name", operator: "in" as const, value: itemAt(outcomes, 0), values: [...new Set(outcomes)] }];
		const read = { label: STANDING_QUERY_LABEL, filters, bound: pageBound(MAX_PAGE_ROWS), skipCount: true, accessLevel: AccessQuery.all };
		const { vertices } = await this.world.shared.getStore().readRecords(read);
		const queries = vertices.map((vertex) => ({ vertex, query: StandingQuerySchema.parse(vertex) })).filter(({ query }) => isWaypointQuery(query));
		const placeOf = ({ vertex }: { vertex: Readonly<Record<string, unknown>> }) => ACCESS_BROADEST_FIRST.indexOf(statedLevel(vertex.accessLevel));
		// The query at the narrowest level is last, so the map holds it in place of the others of its outcome.
		queries.sort((one, other) => placeOf(other) - placeOf(one));
		return new Map(queries.map(({ vertex, query }) => [query.name, standingQueryRead(vertex, query)]));
	}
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
