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
import { AccessQuery } from "../../domains/access-levels.js";
import { writtenLevel } from "../../domains/capability-context.js";
import { getPersistedDomains } from "../../domains/domains.js";
import type { TIndividualAddress } from "../../domains/typed-links.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { itemAt } from "../../domains/item-at.js";
import type { IQuadStore } from "../../steps/ports.js";
import { pageBound } from "../../steps/domains/quad-types.js";
import { STANDING_QUERY_EDGE, STANDING_QUERY_LABEL, StandingQuerySchema } from "../../records/domains/invalidation.js";
import { standingQueryIdOf, STANDING_QUERY_LEVELS } from "../../records/derivations/dependencies.js";
import { referencedNames, WRITE_VERB } from "../../records/domains/unit.js";
import { watchedQuery } from "../../records/pipelines/staleness.js";
import { recordOf } from "../../records/pipelines/record-reads.js";
import { writeAll } from "../../records/pipelines/write-many.js";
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

/** Whether `world` declares the standing query's type, so its store holds standing queries. */
export const holdsStandingQueries = (world: TWorld): boolean => getPersistedDomains(world.domains).some(({ topology }) => topology.persistedAs === STANDING_QUERY_LABEL);

/** Registers `statement` as the standing query of the waypoint `outcome` at the read level of the call in force, unless `store` holds it
 *  for that statement already, whose evaluation would be the same. */
export async function registerWaypointQuery(store: IQuadStore, outcome: string, statement: TStatedStatement, now: Date): Promise<void> {
	const held = await recordOf(store, STANDING_QUERY_LABEL, standingQueryIdOf(outcome, writtenLevel(STANDING_QUERY_LEVELS)), AccessQuery.all);
	if (held !== undefined && StandingQuerySchema.parse(held).statement.line === statement.line) return;
	await writeAll(store, [{ verb: WRITE_VERB.merge, node: watchedQuery(outcome, statement, now) }]);
}

/** The standing query a waypoint is registered as: its address, the step record of its last evaluation and the verdict that evaluation
 *  stated, each null before its first. */
export type TWaypointStandingQuery = { readonly address: TIndividualAddress; readonly evaluatedBy: string | null; readonly verdict: TWaypointVerdict | null };

/** The standing query each waypoint of `outcomes` is registered as, by its outcome, among those the call in force reads, in one read of
 *  at most `MAX_PAGE_ROWS` standing queries. */
export async function waypointQueries(store: IQuadStore, outcomes: readonly string[]): Promise<Map<string, TWaypointStandingQuery>> {
	if (outcomes.length === 0) return new Map();
	const filters = [{ predicate: "name", operator: "in" as const, value: itemAt(outcomes, 0), values: [...new Set(outcomes)] }];
	const { vertices } = await store.readRecords({ label: STANDING_QUERY_LABEL, filters, bound: pageBound(MAX_PAGE_ROWS), skipCount: true, accessLevel: AccessQuery.all });
	return new Map(
		vertices.map((vertex) => {
			const { name, id, verdict, statement } = StandingQuerySchema.parse(vertex);
			return [
				name,
				{
					address: { persistedAs: STANDING_QUERY_LABEL, id },
					evaluatedBy: evaluatedStepOf(vertex[STANDING_QUERY_EDGE.evaluatedBy]),
					verdict: storedVerdict(verdict, statement.line),
				},
			];
		}),
	);
}

/** The verdict a standing query's last evaluation of `line` stated, with its cause where it isn't proved, or null before its first. */
function storedVerdict(verdict: TVerdict | undefined, line: string): TWaypointVerdict | null {
	if (verdict === undefined) return null;
	if (verdict === VERDICT.proved) return { verdict };
	return { verdict, cause: `the standing query's last evaluation of \`${line}\` states ${verdict}` };
}

/** The step record a standing query's edge to its last evaluation names, null before its first evaluation. */
function evaluatedStepOf(evaluatedBy: unknown): string | null {
	if (evaluatedBy === undefined) return null;
	const named = referencedNames(evaluatedBy);
	if (named.length !== 1) throw new Error(`a standing query's edge to its evaluation states ${JSON.stringify(evaluatedBy)}, which doesn't reference one step record`);
	return itemAt(named, 0).id;
}
