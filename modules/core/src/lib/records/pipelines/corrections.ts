/**
 * The reads of corrections: the assertions of claims' test cases, the held correction of each
 * record a view shows, and a store's refusal of an automatic write of a claim a person corrected. Each is one
 * bounded read of each kind of record over the whole set, so a read of one record and a read of a page take the same count of reads.
 */
import { AccessQuery, type AccessLevel, visibilityOf } from "../../domains/access-levels.js";
import { getPersistedDomains } from "../../domains/domains.js";
import { topologyEdges, type TEdgeDef } from "../../domains/domain-topology.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, type TEarlOutcome } from "../../domains/earl.js";
import type { TVerdict } from "../../domains/protocol.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy } from "../../domains/references.js";
import { CausedRefusal, refusalError, REMEDY } from "../../transport/domains/rpc-wire.js";
import { itemAt } from "../../domains/item-at.js";
import { runReadingEveryTypeAt, type TCallAttribution } from "../../domains/capability-context.js";
import { holdsOneOf, pageBound, type TGraphQueryFields, type TSearchCondition } from "../../steps/domains/quad-types.js";
import { ClaimAssertionSchema, type TClaimAssertion, type THeldCorrection } from "../domains/correction.js";
import { curieOf, referencedNames, type TRecordName } from "../domains/unit.js";
import { claimTestCaseOf, heldCorrection, outcomeVerdict, standingAssertions, recordClaimTestCase, type TClaimDeclaration } from "../derivations/corrections.js";
import { readIdOf } from "../derivations/record-iri.js";
import type { TPart, TStatedPart } from "../derivations/unit-parts.js";
import type { TPartDeclaration } from "../derivations/edge-declarations.js";
import { writesManually, type TWriter } from "../derivations/recall.js";
import type { TRecordReader } from "./record-reads.js";
import { DECLARED_READ_BOUND, exceeded } from "./declared-edge-reads.js";
import { latestAssertionRecords } from "./latest-assertions.js";
import { declaresType, type TStaleRecordsPorts } from "./stale-reads.js";

/** A type's claim declaration with the field that identifies its records. */
export type TClaimTopology = TClaimDeclaration & { readonly id: string; readonly edges: Readonly<Record<string, TEdgeDef>> };

/** Returns the claim declaration of the persisted type `label` among `domains`, or undefined where the type doesn't declare a claim. */
export function claimDeclarationOf(domains: TStaleRecordsPorts["domains"], label: string): TClaimTopology | undefined {
	const topology = getPersistedDomains(domains).find((domain) => domain.topology.persistedAs === label)?.topology;
	const claim = topology?.claim;
	return topology === undefined || claim === undefined ? undefined : { claim, edges: topologyEdges(topology), id: topology.id };
}

/** Reads the records of `query`, of the type `label`, in one read of up to `DECLARED_READ_BOUND` records, and throws the refusal of a read
 *  that holds more (`exceeded`). */
async function readBounded(store: TRecordReader, query: Omit<TGraphQueryFields, "bound"> & { label: string }): Promise<Record<string, unknown>[]> {
	const page = await store.readRecords({ ...query, bound: pageBound(DECLARED_READ_BOUND) });
	if (page.total > page.vertices.length) throw refusalError(exceeded(query.label, page.total));
	return page.vertices;
}

/** Reads the assertions of each claim test case `testCases` names that the call in force reads, by the test case's id, each with its
 *  result's outcome and what the result states: one read of the assertions and one of their results. The store declares EARL assertions. */
export const claimAssertionsOf = (store: TRecordReader, testCases: readonly string[]): Promise<ReadonlyMap<string, TClaimAssertion[]>> => assertionsOfTests(store, testCases, []);

/** Reads the assertions of each test case `testCases` names that also match `conditions`, such as naming one subject, as `claimAssertionsOf`
 *  reads them. Under `assuming`, the read composes the set's members with the stored assertions. */
export const assertionsOfTests = (store: TRecordReader, testCases: readonly string[], conditions: readonly TSearchCondition[]): Promise<ReadonlyMap<string, TClaimAssertion[]>> =>
	assertionsOf(store, testCases, conditions);

/** Reads the assertion each test case `testCases` names was last tested by, by the test case's id, however many the store holds, with one
 *  read of their results. */
export async function latestAssertionOfTests(store: TRecordReader, testCases: readonly string[]): Promise<ReadonlyMap<string, TClaimAssertion>> {
	const latest = await statedAssertions(store, [...(await latestAssertionRecords(store, testCases)).values()]);
	return new Map([...latest].flatMap(([test, [assertion]]) => (assertion === undefined ? [] : [[test, assertion] as const])));
}

/** The assertions of each test case `testCases` names that also match `conditions`, by the test case's id, as one bounded read of the
 *  assertions and one of their results. */
async function assertionsOf(store: TRecordReader, testCases: readonly string[], conditions: readonly TSearchCondition[]): Promise<ReadonlyMap<string, TClaimAssertion[]>> {
	if (testCases.length === 0) return new Map();
	const filters = [holdsOneOf(EARL_ASSERTION_EDGE.test, testCases), ...conditions];
	return statedAssertions(store, await readBounded(store, { label: EARL_LABEL.assertion, filters, accessLevel: AccessQuery.all }));
}

/** What each of `assertions`, assertion records a read returned, states, by its test case's id, in their order, with what its result states,
 *  as one read of the results. An assertion whose agent or result the call doesn't read is left out. */
async function statedAssertions(store: TRecordReader, assertions: readonly Record<string, unknown>[]): Promise<ReadonlyMap<string, TClaimAssertion[]>> {
	const resultOf = (vertex: Record<string, unknown>) => referencedNames(vertex[EARL_ASSERTION_EDGE.result])[0];
	const named = [...new Set(assertions.flatMap((vertex) => [resultOf(vertex)].flatMap((result) => (result === undefined ? [] : [result.id]))))];
	const results = named.length === 0 ? [] : await readBounded(store, { label: EARL_LABEL.testResult, named, accessLevel: AccessQuery.all });
	const resultsById = new Map(results.map((result) => [readIdOf(result), result]));
	const read = new Map<string, TClaimAssertion[]>();
	for (const vertex of assertions) {
		const [test] = referencedNames(vertex[EARL_ASSERTION_EDGE.test]);
		const [by] = referencedNames(vertex[EARL_ASSERTION_EDGE.assertedBy]);
		const [assumedIn] = referencedNames(vertex[EARL_ASSERTION_EDGE.assumedIn]);
		const resultName = resultOf(vertex);
		const result = resultName === undefined ? undefined : resultsById.get(resultName.id);
		if (test === undefined || by === undefined || result === undefined) continue;
		const assertion = ClaimAssertionSchema.parse({
			assertion: readIdOf(vertex),
			assertedBy: by.id,
			mode: vertex.mode,
			outcome: result.outcome,
			...(result.info === undefined ? {} : { info: result.info }),
			generatedAtTime: vertex.generatedAtTime,
			accessLevel: vertex.accessLevel,
			...(assumedIn === undefined ? {} : { assumedIn: assumedIn.id }),
			...(typeof vertex.signedRequest === "string" ? { signedRequest: vertex.signedRequest } : {}),
		});
		read.set(test.id, [...(read.get(test.id) ?? []), assertion]);
	}
	return read;
}

/** Reads whether the assertions of `subject` against `test` the call in force reads state `outcome` (`outcomeVerdict`), with the outcomes
 *  the standing assertions state. Under `assuming`, the read composes the set's members with the stored assertions. */
export async function outcomeStated(store: TRecordReader, subject: string, test: string, outcome: TEarlOutcome): Promise<{ verdict: TVerdict; stated: TEarlOutcome[] }> {
	const assertions = (await assertionsOfTests(store, [test], [holdsOneOf(EARL_ASSERTION_EDGE.subject, [subject])])).get(test) ?? [];
	return { verdict: outcomeVerdict(assertions, outcome), stated: [...new Set(standingAssertions(assertions).map((assertion) => assertion.outcome))] };
}

/** The held correction of each record of `records` to the call in force, by `curieOf` of the record: one read of the records of each type
 *  that declares a claim, one of their test cases' assertions and one of those assertions' results. A store that doesn't declare EARL
 *  assertions holds none, and isn't read. */
export async function correctionsOfRecords(ports: TStaleRecordsPorts, records: readonly TRecordName[]): Promise<ReadonlyMap<string, THeldCorrection>> {
	if (records.length === 0 || !declaresType(ports.domains, EARL_LABEL.assertion)) return new Map();
	const claims: { curie: string; testCase: string }[] = [];
	for (const [label, named] of Map.groupBy(records, (record) => record.label)) {
		const declaration = claimDeclarationOf(ports.domains, label);
		if (declaration === undefined) continue;
		for (const vertex of await readBounded(ports.store, { label, named: [...new Set(named.map(({ id }) => id))], accessLevel: AccessQuery.all })) {
			const testCase = recordClaimTestCase(label, declaration, vertex);
			if (testCase !== undefined) claims.push({ curie: curieOf({ label, id: readIdOf(vertex) }), testCase: testCase.id });
		}
	}
	const assertions = await claimAssertionsOf(ports.store, [...new Set(claims.map(({ testCase }) => testCase))]);
	return new Map(
		claims.flatMap(({ curie, testCase }) => {
			const held = heldCorrection(assertions.get(testCase) ?? []);
			return held === undefined ? [] : [[curie, held] as const];
		}),
	);
}

/** The message of the refusal of a claim whose correction the caller doesn't read. */
export const unreadCorrectionRefusal = ({ label, id }: TRecordName): string =>
	`${label} "${id}" states a claim that a correction this call can't read stands against, so an automatic writer doesn't state it again. State another claim, or have a person who reads the correction review it`;

/**
 * Returns the refusal of an automatic write of the claim `part` states at `level`, where a person corrected the claim at that level or a
 * broader one (`heldCorrection`, which a person's correction alone is), or undefined where the part doesn't state every field of its
 * claim's key or no correction holds.
 * `store` reads the claim's assertions within the call in force at `level`, which reads that level and each more widely read one, so a
 * `confidential` correction doesn't refuse an `unrestricted` claim, whose refusal would state the correction to an `unrestricted` reader.
 */
export async function correctedClaimRefusal(store: TRecordReader, declaration: TClaimDeclaration, part: TPart, level: AccessLevel): Promise<CausedRefusal | undefined> {
	const testCase = claimTestCaseOf(
		part.label,
		declaration,
		(field) => part.fields[field],
		(field) => part.edges.filter(({ rel }) => rel === field),
	);
	if (testCase === undefined) return undefined;
	const assertions = async () => (await claimAssertionsOf(store, [testCase.id])).get(testCase.id) ?? [];
	const held = heldCorrection(await runReadingEveryTypeAt(visibilityOf(level), assertions));
	if (held === undefined) return undefined;
	const claim = { persistedAs: part.label, id: part.id };
	// C-DECISION: a correction refuses the write whatever types its caller reads, and only a caller who reads the correction is told which it is, who made it, when and why.
	if (!(await assertions()).some(({ assertion }) => assertion === held.assertion))
		return new CausedRefusal({ cause: REFUSAL_CAUSE.corrected, claim }, { do: REMEDY.edit, field: itemAt(declaration.claim.key, 0) }, unreadCorrectionRefusal(part));
	const correction = { persistedAs: EARL_LABEL.assertion, id: held.assertion };
	return new CausedRefusal(
		{ cause: REFUSAL_CAUSE.corrected, claim, correction },
		individualRemedy(correction),
		`${part.label} "${part.id}" states a claim ${held.assertedBy} corrected at ${held.generatedAtTime}${held.info === undefined ? "" : `: ${held.info}`}, so an automatic writer doesn't state it again. Open the correction`,
	);
}

/**
 * Refuses an automatic write of a claim of `parts` a person corrected at the claim's level or a more widely read one:
 * every write but a person's (`writesManually`): the instance acting as itself, an agent's call such as a model's, and a call no key signed
 * directly. `declarationOf` returns each part's declaration, whose `claim` names the fields and edges that state it, and each part states
 * the level the store writes it at. Every store that declares EARL assertions applies it before it writes a unit, so each refuses a write alike.
 */
export async function refuseCorrectedClaims(
	reader: TRecordReader,
	writer: TWriter,
	call: TCallAttribution,
	parts: readonly TPart[],
	declarationOf: TClaimDeclarationOf,
): Promise<void> {
	for (const { part, claim, edges } of automaticClaims(writer, call, parts, declarationOf)) {
		const refusal = await correctedClaimRefusal(reader, { claim, edges }, part, part.fields.accessLevel);
		if (refusal !== undefined) throw refusal;
	}
}

/** What a check for corrections reads of a type's declaration. */
type TClaimDeclarationOf = (label: string) => Pick<TPartDeclaration, "claim" | "edges"> | undefined;

/** The parts of `parts` that state a claim in an automatic write, each with its type's claim and edges: the parts `refuseCorrectedClaims`
 *  reads corrections of. A person's write has none. */
export function automaticClaims<P extends TStatedPart>(writer: TWriter, call: TCallAttribution, parts: readonly P[], declarationOf: TClaimDeclarationOf) {
	if (writesManually(writer, call)) return [];
	return parts.flatMap((part) => {
		const declaration = declarationOf(part.label);
		return declaration?.claim === undefined ? [] : [{ part, claim: declaration.claim, edges: declaration.edges }];
	});
}
