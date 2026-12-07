/**
 * The hypothesis a badge's discussion offers. A badge whose state rests on an EARL assertion, as a held correction's does, offers an
 * assertion set of one member that states the assertion's other outcome of its subject and its test case, at the assertion's level.
 * A branch of a conversation whose question names the set runs its steps under it, through the `assuming` combinator, as reads.
 */
import {
	ASSERTION_SET_FIELD,
	ASSUMING_MODE,
	EARL_ASSERTION_EDGE,
	EARL_LABEL,
	EARL_OUTCOME,
	type TAssertionSet,
	type TAssumedAssertion,
	type TEarlOutcome,
} from "@haibun/core/lib/domains/earl.js";
import type { AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { DENOTES, type TIndividualAddress } from "@haibun/core/lib/domains/typed-links.js";
import type { TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { EDGE_DIRECTION, type TQuadEdge } from "@haibun/core/lib/quad-types.js";
import { ASSUMING_PARAM, RPC_METHOD } from "../../domains/elements.js";
import type { TBadgeAssertion } from "../../domains/schemas.js";
import { reads, type TLink } from "../domains/links.js";

/** The outcome a hypothesis states in place of an assertion's: `passed` in place of `failed`, and `failed` in place of `passed`. An
 *  outcome that states no verdict, such as `cantTell`, has none. */
const OTHER_OUTCOME: Partial<Record<TEarlOutcome, TEarlOutcome>> = { [EARL_OUTCOME.passed]: EARL_OUTCOME.failed, [EARL_OUTCOME.failed]: EARL_OUTCOME.passed };
export const otherOutcome = (outcome: TEarlOutcome): TEarlOutcome | undefined => OTHER_OUTCOME[outcome];

/** The address of the assertion a badge's state rests on. */
export const assertionAddress = ({ assertion }: Pick<TBadgeAssertion, "assertion">): TIndividualAddress => ({ persistedAs: EARL_LABEL.assertion, id: assertion });

/** The edges of an assertion a member states: the test subject and the test case. */
const MEMBER_EDGES = [EARL_ASSERTION_EDGE.subject, EARL_ASSERTION_EDGE.test] as const;
export type TMemberLack = (typeof MEMBER_EDGES)[number] | "outcome";

/**
 * Returns the member that states the other outcome of `assertion`, whose read states the edges `edges`: the ids of the records its
 * `subject` and `test` edges reach, as `idOf` reads a record's id, and the outcome `otherOutcome` returns. Returns what the assertion
 * lacks where its outcome has no other, or its read doesn't state one of the edges or the id of the record one reaches.
 */
export function memberOtherwise(
	assertion: TBadgeAssertion,
	edges: readonly TQuadEdge[],
	idOf: (record: Record<string, unknown>) => string | undefined,
): { member: TAssumedAssertion } | { lacks: TMemberLack } {
	const outcome = otherOutcome(assertion.outcome);
	if (outcome === undefined) return { lacks: "outcome" };
	const reached = (rel: string): string | undefined => {
		const edge = edges.find(({ type, direction }) => type === rel && direction === EDGE_DIRECTION.out);
		return edge === undefined ? undefined : idOf(edge.target);
	};
	const [subject, test] = MEMBER_EDGES.map(reached);
	if (subject === undefined) return { lacks: EARL_ASSERTION_EDGE.subject };
	if (test === undefined) return { lacks: EARL_ASSERTION_EDGE.test };
	return { member: { subject, test, outcome, info: `${outcome} assumed in place of the ${assertion.outcome} assertion ${assertion.assertion}` } };
}

/** What a create of an assertion set states: its name, how it composes, its members, its level and its time. The store states its
 *  maker, the mode of its members and its id, which its maker and its name derive. */
export type TAssertionSetData = Pick<TAssertionSet, "name" | typeof ASSERTION_SET_FIELD.mode | typeof ASSERTION_SET_FIELD.members | "generatedAtTime"> & {
	accessLevel: AccessLevel;
};

// X-DECISION: the set composes in place of the stored assertions of its member's subject and test case. In addition to them, the member
// and the assertion it differs from would read as a contradiction, and "assume otherwise" states the member alone.
/** Returns the data of the set that states `member` in place of `assertion`, at the assertion's level, made at `now`. Its name states the
 *  member's outcome and the assertion, so a reader who states the hypothesis again revises the one set. */
export const setOtherwise = (assertion: TBadgeAssertion, member: TAssumedAssertion, now: string): TAssertionSetData => ({
	name: `${member.outcome} in place of ${assertion.assertion}`,
	[ASSERTION_SET_FIELD.mode]: ASSUMING_MODE.inPlaceOf,
	[ASSERTION_SET_FIELD.members]: [member],
	accessLevel: assertion.accessLevel,
	generatedAtTime: now,
});

/** A turn as its branch's hypothesis reads it: its question, the turn it replies to and the records its question names. */
export type TBranchTurn = { readonly askId: string | null; readonly inReplyTo?: string; readonly bundle: readonly TContextPattern[] };

// X-DECISION: a turn's envelope doesn't state a hypothesis, so a branch's set is the assertion set its question, or the nearest question
// it replies to, names among its records.
/** Returns the assertion set the branch of the turn `askId` names runs under: the first set the turn's question names among its records,
 *  or else the nearest turn it replies to does. Undefined where none names one. */
export function assumedSetOfTurn(turns: readonly TBranchTurn[], askId: string): TIndividualAddress | undefined {
	const byQuestion = new Map(turns.flatMap((turn) => (turn.askId === null ? [] : [[turn.askId, turn] as const])));
	const read = new Set<string>();
	for (let at: string | undefined = askId; at !== undefined && !read.has(at); at = byQuestion.get(at)?.inReplyTo) {
		read.add(at);
		const turn = byQuestion.get(at);
		const set = turn?.bundle.find((pattern) => pattern.kind === DENOTES.individual && pattern.persistedAs === EARL_LABEL.assertionSet);
		if (set !== undefined && set.kind === DENOTES.individual) return { persistedAs: set.persistedAs, id: set.id };
	}
	return undefined;
}

/** Returns the link that proves the call of `method` with `params` under the assertion set `set`, through the `assuming` combinator. It
 *  reads, since a call under a hypothesis writes no record and isn't recorded. */
export const assumingLink = (set: TIndividualAddress, method: string, params: Record<string, unknown>): TLink =>
	reads(RPC_METHOD.ASSUMING, { [ASSUMING_PARAM.set]: set, [ASSUMING_PARAM.statements]: { method, params } });
