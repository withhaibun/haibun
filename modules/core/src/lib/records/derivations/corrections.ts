/**
 * Derives a claim's test case from the values of its claim key, and the correction that holds over a claim from the assertions of its
 * test case a reader reads.
 */
import { EARL_MODE, EARL_OUTCOME, claimTestCase, type TEarlOutcome } from "../../domains/earl.js";
import { VERDICT, type TVerdict } from "../../domains/protocol.js";
import { curieOf, referencedNames, type TRecordName } from "../domains/unit.js";
import type { TClaimAssertion, THeldCorrection } from "../domains/correction.js";

/** What a claim's test case reads of its type's declaration: the claim's key, and the edges the type declares by their field. */
export type TClaimDeclaration = { readonly claim: { readonly key: readonly string[] }; readonly edges: Readonly<Record<string, unknown>> };

/** Returns the value of each field of a claim's key, in the key's order: the sorted typed CURIEs of the records an edge reaches, and a
 *  field's value. `fieldValue` returns the field's value and `targetsOf` the records an edge reaches, so a write's part and a read's record
 *  state one claim's values alike. */
export const claimValuesOf = ({ claim, edges }: TClaimDeclaration, fieldValue: (field: string) => unknown, targetsOf: (field: string) => readonly TRecordName[]): unknown[] =>
	claim.key.map((field) => (edges[field] === undefined ? fieldValue(field) : targetsOf(field).map(curieOf).sort()));

/** Returns the test case of the claim `label`'s record states, where it states every field of its key, else undefined. */
export function claimTestCaseOf(
	label: string,
	declaration: TClaimDeclaration,
	fieldValue: (field: string) => unknown,
	targetsOf: (field: string) => readonly TRecordName[],
): TRecordName | undefined {
	const values = claimValuesOf(declaration, fieldValue, targetsOf);
	const stated = values.every((value) => value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0));
	return stated ? claimTestCase(label, values) : undefined;
}

/** Returns the test case of the claim a read's record states, reading each edge of its key as the references the record holds. */
export const recordClaimTestCase = (label: string, declaration: TClaimDeclaration, vertex: Readonly<Record<string, unknown>>): TRecordName | undefined =>
	claimTestCaseOf(
		label,
		declaration,
		(field) => vertex[field],
		(field) => referencedNames(vertex[field]),
	);

/** Whether `a` was made after `b`, by its time and then its id, so of two assertions made at one time one holds. */
const later = (a: TClaimAssertion, b: TClaimAssertion): boolean => (a.generatedAtTime === b.generatedAtTime ? a.assertion > b.assertion : a.generatedAtTime > b.generatedAtTime);

/** The assertions of one test case that hold over the others: the manual ones where any is manual, since a person's assertion holds over
 *  an automatic one, and else each. */
export const prevailingAssertions = (assertions: readonly TClaimAssertion[]): readonly TClaimAssertion[] => {
	const manual = assertions.filter(({ mode }) => mode === EARL_MODE.manual);
	return manual.length > 0 ? manual : assertions;
};

/**
 * Returns the assertions of one test case that stand: of the prevailing assertions
 * (`prevailingAssertions`), each assertor's latest stored assertion, since an assertor's later assertion supersedes its own earlier
 * one, and each member of an assertion set read under `assuming`, which time never supersedes against a stored assertion.
 */
export function standingAssertions(assertions: readonly TClaimAssertion[]): TClaimAssertion[] {
	const prevailing = prevailingAssertions(assertions);
	const members = prevailing.filter(({ assumedIn }) => assumedIn !== undefined);
	const stored = Map.groupBy(
		prevailing.filter(({ assumedIn }) => assumedIn === undefined),
		({ assertedBy }) => assertedBy,
	);
	return [...[...stored.values()].map((byOne) => byOne.reduce((latest, one) => (later(one, latest) ? one : latest))), ...members];
}

/** The verdict of the statement that the assertions of one subject and test case state `outcome`: unknown where none states the test,
 *  proved where each standing assertion (`standingAssertions`) states `outcome`, refuted where each states one other outcome, and a
 *  contradiction where they state different outcomes, as two assertors, or a set's member and a stored assertion, can. */
export function outcomeVerdict(assertions: readonly TClaimAssertion[], outcome: TEarlOutcome): TVerdict {
	const outcomes = new Set(standingAssertions(assertions).map((assertion) => assertion.outcome));
	if (outcomes.size === 0) return VERDICT.unknown;
	if (outcomes.size > 1) return VERDICT.contradiction;
	return outcomes.has(outcome) ? VERDICT.proved : VERDICT.refuted;
}

/**
 * Returns the correction that holds over a claim, of the assertions of its test case a reader reads: a person's, `manual`, alone, and of
 * the standing manual assertions the latest. It is a correction where its outcome is `failed`, so a person's later `passed` supersedes a
 * correction, and a correction its maker removed leaves the claim as it stands. An automatic failed assertion, such as an agent's, is an
 * assertion of the claim's test case alone and never its correction. Undefined where none holds.
 */
export function heldCorrection(assertions: readonly TClaimAssertion[]): THeldCorrection | undefined {
	const manual = assertions.filter(({ mode }) => mode === EARL_MODE.manual);
	const held = standingAssertions(manual).reduce<TClaimAssertion | undefined>((latest, one) => (latest === undefined || later(one, latest) ? one : latest), undefined);
	return held?.outcome === EARL_OUTCOME.failed ? { ...held, outcome: EARL_OUTCOME.failed } : undefined;
}
