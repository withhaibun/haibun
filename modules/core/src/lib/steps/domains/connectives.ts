/**
 * The connectives, which join the statements of one line: `A and B`, `A or B` and `if A then B`. `and` binds the statements it joins more tightly than `or` does, and `or`
 * more tightly than `if … then`, so `A and B or C` holds where A and B do, or where C does. The words of a prefix, such as `not that`, bind more tightly than each
 * connective, so `not that A and B` joins `not that A` to B. A line doesn't state a parenthesis: where a place takes one clause, a statement that joins others is stated
 * as a waypoint and named by the waypoint's outcome.
 */
import { DOMAIN_ALTERNATIVES, DOMAIN_CLAUSE, DOMAIN_CONJUNCTS, DOMAIN_STATEMENT, takesOneStatement } from "../../domains/domains.js";

/** The words that open an implication, and those between its condition and its action. */
export const IMPLICATION_WORDS = { if: "if ", then: " then " } as const;

// C-DECISION: each place of a pattern states by its domain how loosely its statement may hold together, so a prefix such as `not that` takes one clause and a
// qualifier takes any statement. One rule divides every line, and a line names joined statements as a waypoint where a grammar with parentheses would write one.
/** How loosely a statement holds together: a clause isn't joined to another, and an implication is the loosest. */
export const LOOSENESS = { clause: 0, conjunction: 1, disjunction: 2, implication: 3 } as const;
export type TLooseness = (typeof LOOSENESS)[keyof typeof LOOSENESS];

/** The pattern of the step that proves the statements `and` joins. */
export const CONJUNCTION_PATTERN = `{statements: ${DOMAIN_CONJUNCTS}}`;
/** The pattern of the step that proves the statements `or` joins. */
export const DISJUNCTION_PATTERN = `{alternatives: ${DOMAIN_ALTERNATIVES}}`;
/** The pattern of the step that proves an implication. */
export const IMPLICATION_PATTERN = `${IMPLICATION_WORDS.if}{condition: ${DOMAIN_STATEMENT}}${IMPLICATION_WORDS.then}{action: ${DOMAIN_STATEMENT}}` as const;

/** A connective that joins any count of statements: the words between two of them, its step's pattern with the place that holds them, how loosely each of them may
 *  hold together, and how loosely they hold together once it joins them. */
export type TListConnective = { readonly words: string; readonly pattern: string; readonly place: string; readonly takes: TLooseness; readonly looseness: TLooseness };
/** The connectives that join any count of statements, by the domain of the place that holds the statements. */
export const LIST_CONNECTIVES: ReadonlyMap<string, TListConnective> = new Map<string, TListConnective>([
	[DOMAIN_ALTERNATIVES, { words: " or ", pattern: DISJUNCTION_PATTERN, place: "alternatives", takes: LOOSENESS.conjunction, looseness: LOOSENESS.disjunction }],
	[DOMAIN_CONJUNCTS, { words: " and ", pattern: CONJUNCTION_PATTERN, place: "statements", takes: LOOSENESS.clause, looseness: LOOSENESS.conjunction }],
]);
/** The words of each connective between two statements. */
export const JOINING_WORDS: readonly string[] = [...[...LIST_CONNECTIVES.values()].map(({ words }) => words), IMPLICATION_WORDS.then];

/** How loosely a statement of a step of `pattern` holds together. */
export function loosenessOf(pattern: string): TLooseness {
	if (pattern === IMPLICATION_PATTERN) return LOOSENESS.implication;
	const joining = [...LIST_CONNECTIVES.values()].find((connective) => connective.pattern === pattern);
	return joining === undefined ? LOOSENESS.clause : joining.looseness;
}

/** How loosely each statement a place of `domain` takes may hold together, or undefined where the domain doesn't hold statements. */
export function takenBy(domain: string): TLooseness | undefined {
	if (domain === DOMAIN_CLAUSE) return LOOSENESS.clause;
	return takesOneStatement(domain) ? LOOSENESS.implication : LIST_CONNECTIVES.get(domain)?.takes;
}
