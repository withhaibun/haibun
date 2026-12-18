/**
 * Records what an assertor states of a subject as EARL assertions (EARL 1.0, https://www.w3.org/TR/EARL10-Schema/): each result
 * an assertion the step made, linked to the assertor, the subject, the test case and the result. Each assertion names whoever made it
 * and its mode as the call in force attributes them (`assertionAttribution`), which the store checks again.
 */
import { HAIBUN_URN } from "../../domains/vocabularies.js";
import {
	ATTESTATION_STATE,
	attestationAssertions,
	attestationId,
	claimTestCase,
	EARL_ASSERTION_EDGE,
	EARL_LABEL,
	EARL_MODE,
	EARL_OUTCOME,
	EARL_RESULT_EDGE,
	OUTCOME_OF_VERDICT,
	quorumTestCase,
	TEST_CASE_KIND,
	type TAttested,
	type TEarlAssertions,
} from "../../domains/earl.js";
import type { TAssumedClaim } from "../domains/claim.js";
import { PRINCIPAL_LABEL, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { curieOf, referencedIds, referencedNames, referenceTo, WRITE_VERB, type TRecordName, type TReference, type TUnitWrite } from "../domains/unit.js";
import { writeAll } from "./write-many.js";
import { itemAt } from "../../domains/item-at.js";
import type { IQuadStore } from "../../steps/ports.js";
import { AccessLevelSchema, AccessQuery, readMoreWidely, statedLevel, type AccessLevel } from "../../domains/access-levels.js";
import { attributedFor, callAttribution, callSignedRequest, inCall } from "../../domains/capability-context.js";
import { canonicalJson } from "../../domains/content-address.js";
import { assertionAttribution, recallRelsOf, writerOf, type TAssertionAttribution } from "../derivations/recall.js";
import { claimValuesOf } from "../derivations/corrections.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy, typeCollectionRemedy } from "../../domains/references.js";
import { CausedRefusal } from "../../transport/domains/rpc-wire.js";
import { recordOf, recordsNamed, type TRecordReader } from "./record-reads.js";
import { assertionsOfTests, claimDeclarationOf } from "./corrections.js";
import type { TClaimAssertion } from "../domains/correction.js";
import { holdsOneOf } from "../../steps/domains/quad-types.js";
import type { TStaleRecordsPorts } from "./stale-reads.js";

/** The assertions of one subject a step makes: the subject, the step, and each result against its test case, as `TEarlAssertions` states
 *  them apart from their assertor. */
type TAsserted = Omit<TEarlAssertions, "assertor">;

/** A record with the level it is written at. */
type TLeveled<T> = T & { accessLevel: AccessLevel };

/** The assertions of one subject at their levels: the subject and each test case at the level `sharedAt` reads for it. */
type TLeveledAsserted = Omit<TAsserted, "subject" | "results"> & {
	subject: TLeveled<TAsserted["subject"]>;
	results: (Omit<TAsserted["results"][number], "test"> & { test: TLeveled<TAsserted["results"][number]["test"]> })[];
};

/** The shared records the store holds, by typed CURIE, as `recordsNamed` reads them. */
type THeld = ReadonlyMap<string, Record<string, unknown>>;

/** Reads the shared records of `sets` the store holds, the assertor, each subject and each test case, one read of each type. */
const heldShared = (store: TRecordReader, sets: readonly TEarlAssertions[]): Promise<THeld> =>
	recordsNamed(
		store,
		sets.flatMap(({ assertor, subject, results }) => [
			{ label: EARL_LABEL.assertor, id: assertor.id },
			{ label: EARL_LABEL.testSubject, id: subject.id },
			...results.map(({ test }) => ({ label: EARL_LABEL.testCase, id: test.id })),
		]),
		AccessQuery.all,
	);

// X-DECISION: an assertor, a subject or a test case is shared by every assertion that names it, so a writer that doesn't state its level
// passes back the level the store holds it at, and a record the store doesn't hold is written at the assertions' level.
/** Returns a shared record of a set of assertions at the level it states, else at the level the store holds it at, else at `level`. */
function sharedAt<T extends { id: string; accessLevel?: AccessLevel }>(held: THeld, label: string, record: T, level: AccessLevel): TLeveled<T> {
	const stored = held.get(curieOf({ label, id: record.id }));
	return { ...record, accessLevel: record.accessLevel ?? (stored === undefined ? level : statedLevel(stored.accessLevel)) };
}

/** Returns a set of assertions with its assertor, its subject and each test case at the level `sharedAt` reads for it. */
function leveledSet(held: THeld, { assertor, ...asserted }: TEarlAssertions): { assertor: TLeveled<TEarlAssertions["assertor"]>; asserted: TLeveledAsserted } {
	const { accessLevel } = asserted;
	return {
		assertor: sharedAt(held, EARL_LABEL.assertor, assertor, accessLevel),
		asserted: {
			...asserted,
			subject: sharedAt(held, EARL_LABEL.testSubject, asserted.subject, accessLevel),
			results: asserted.results.map((result) => ({ ...result, test: sharedAt(held, EARL_LABEL.testCase, result.test, accessLevel) })),
		},
	};
}

/** Returns how the call in force attributes the EARL assertions it writes. The instance acting as itself names its declared assertor, so
 *  the principal it acts as isn't read. */
const attributionInForce = (): TAssertionAttribution =>
	assertionAttribution(
		writerOf(attributedFor(), () => undefined),
		callAttribution(inCall()),
	);

/** The mode in which the call in force writes an EARL assertion: `manual` for a person's own call that its caller's key signed, and
 *  `automatic` for the instance's, an agent's and every other call. Refuses a delegated call that doesn't prove a key, as a write does. */
export const modeInForce = (): TAssertionAttribution["mode"] => attributionInForce().mode;

/** The units that state the assertor of an assertion and the edge an assertion names it through, as `attribution` states them: the
 *  declared `assertor` where the instance acts as itself and the writer states one, the principal of a delegated call, and else neither,
 *  where the store states the principal the instance acts as. */
function assertedByOf(
	attribution: TAssertionAttribution,
	assertor: TLeveled<TEarlAssertions["assertor"]> | undefined,
	generatedAtTime: string,
): { units: TUnitWrite[]; edge: Record<string, TReference> } {
	if (!attribution.asItself) return { units: [], edge: { [EARL_ASSERTION_EDGE.assertedBy]: referenceTo(PRINCIPAL_LABEL, attribution.principal) } };
	if (assertor === undefined) return { units: [], edge: {} };
	return {
		units: [{ verb: WRITE_VERB.merge, node: { "@type": EARL_LABEL.assertor, ...assertor, generatedAtTime } }],
		edge: { [EARL_ASSERTION_EDGE.assertedBy]: referenceTo(EARL_LABEL.assertor, assertor.id) },
	};
}

/** Returns the id of an assertion of a subject against a test case. */
type TAssertionIdOf = (subject: string, test: string) => string;

/** The ids of the assertions `step` makes: one assertion states one subject's result against one test case in one step. */
const stepAssertionIds =
	(step: string): TAssertionIdOf =>
	(subject, test) =>
		`${step} ${subject} ${test}`;

/** The units that record what an assertor states of a subject at `generatedAtTime` (an ISO time), each record stating that time,
 *  attributed as `attribution` states, each assertion with the id `idOf` returns, and the index of each assertion's unit among them.
 *  Each assertion, its result and its pointers are written at the assertions' level, and the assertor, the subject and each test case
 *  at the level `sharedLevels` read for them. */
function earlUnits(
	{ accessLevel, subject, step, results }: TLeveledAsserted,
	assertor: TLeveled<TEarlAssertions["assertor"]> | undefined,
	attribution: TAssertionAttribution,
	generatedAtTime: string,
	idOf: TAssertionIdOf,
): { units: TUnitWrite[]; assertionIndices: number[] } {
	const assertedBy = assertedByOf(attribution, assertor, generatedAtTime);
	const units: TUnitWrite[] = [...assertedBy.units, { verb: WRITE_VERB.merge, node: { "@type": EARL_LABEL.testSubject, ...subject, generatedAtTime } }];
	const assertionIndices: number[] = [];
	for (const {
		test,
		result: { pointers, ...resultFields },
		used,
	} of results) {
		const id = idOf(subject.id, test.id);
		// The assertion owns its result, so it is written with it in one unit, after the test case it names.
		units.push({ verb: WRITE_VERB.merge, node: { "@type": EARL_LABEL.testCase, ...test, generatedAtTime } });
		assertionIndices.push(units.length);
		units.push({
			verb: WRITE_VERB.create,
			node: {
				"@type": EARL_LABEL.assertion,
				id,
				mode: attribution.mode,
				generatedAtTime,
				accessLevel,
				...assertedBy.edge,
				[EARL_ASSERTION_EDGE.subject]: referenceTo(EARL_LABEL.testSubject, subject.id),
				[EARL_ASSERTION_EDGE.test]: referenceTo(EARL_LABEL.testCase, test.id),
				[EARL_ASSERTION_EDGE.result]: {
					...resultFields,
					id: `${id} result`,
					generatedAtTime,
					accessLevel,
					...(pointers && pointers.length > 0
						? { [EARL_RESULT_EDGE.pointer]: pointers.map((expression, p) => ({ "@type": EARL_LABEL.pointer, id: `${id} pointer ${p}`, expression, generatedAtTime, accessLevel })) }
						: {}),
				},
				[EARL_ASSERTION_EDGE.wasGeneratedBy]: referenceTo(SEQ_PATH_LABEL, step),
				...(used === undefined ? {} : { [EARL_ASSERTION_EDGE.used]: [...used] }),
			},
		});
	}
	return { units, assertionIndices };
}

// X-DECISION: the assertor, the subject and the test case of an assertion are shared by every assertion that names them, and a merge of one
// the store holds states the time of its own write, which changes the record and gives it a new version, so a writer that read the record
// earlier is refused. A merge of a held record leaves the time the record was generated as it is.
/** Returns the units with the merge of each record the store holds, at any level, written without the time its writer states. Each
 *  record merged is looked up once, through `versionOf`, which reads every level, so a writer doesn't restate the generation of a
 *  record above its own level. */
async function keepingGeneration(store: Pick<IQuadStore, "versionOf">, units: readonly TUnitWrite[]): Promise<TUnitWrite[]> {
	const named = units.flatMap(({ verb, node }) => (verb === WRITE_VERB.merge ? [{ label: String(node["@type"]), id: String(node.id) }] : []));
	const merged = [...new Map(named.map((name) => [curieOf(name), name])).values()];
	const held = new Set((await Promise.all(merged.map(async (name) => ((await store.versionOf(name)) === null ? [] : [curieOf(name)])))).flat());
	return units.map((unit) => {
		if (unit.verb !== WRITE_VERB.merge || !held.has(curieOf({ label: String(unit.node["@type"]), id: String(unit.node.id) }))) return unit;
		const { generatedAtTime: _generated, ...stated } = unit.node;
		return { ...unit, node: stated };
	});
}

/** Records what each assertor states of each subject at `at` (an ISO time) in one batch, in one transaction where the store offers
 *  one: each result as an assertion the step made, linked to the assertor, the subject, the test case and the result. Returns the
 *  assertions' ids of each set of assertions, in their order, each of the step, the subject and the test case. */
export async function writeEachEarlAssertions(
	store: Pick<IQuadStore, "writeMany" | "versionOf" | "readRecords">,
	sets: readonly TEarlAssertions[],
	at: string,
): Promise<string[][]> {
	const attribution = attributionInForce();
	const held = await heldShared(store, sets);
	const made = sets.map((set) => leveledSet(held, set)).map(({ assertor, asserted }) => earlUnits(asserted, assertor, attribution, at, stepAssertionIds(asserted.step)));
	const ids = await writeAll(
		store,
		await keepingGeneration(
			store,
			made.flatMap(({ units }) => units),
		),
	);
	let offset = 0;
	return made.map(({ units, assertionIndices }) => {
		const start = offset;
		offset += units.length;
		return assertionIndices.map((index) => itemAt(ids, start + index));
	});
}

/** Records what an assertor states of a subject at `at` (an ISO time): each result as an assertion the step made, linked to the
 *  assertor, the subject, the test case and the result. Returns the assertions' ids, each of the step, the subject and the test case. */
export async function writeEarlAssertions(store: Pick<IQuadStore, "writeMany" | "versionOf" | "readRecords">, assertions: TEarlAssertions, at: string): Promise<string[]> {
	return itemAt(await writeEachEarlAssertions(store, [assertions], at), 0);
}

/** The assertor of the claims about the records a step whose products are assumed wrote: actuality's reasoner. */
const REASONER = { id: HAIBUN_URN.reasoner, name: "haibun's reasoner, under the rules of OWL 2 RL" };

/** Returns the claims about the records a step wrote as EARL assertions the step made, one set for each record: the record by its
 *  typed CURIE as the subject, each claim's test as its test case, its verdict as the outcome, its proof as what the result states,
 *  and the field a claim is of as where in the subject the result applies. */
export function claimAssertions(step: string, claims: readonly TAssumedClaim[], accessLevel: AccessLevel): TEarlAssertions[] {
	return [...Map.groupBy(claims, ({ subject }) => curieOf(subject))].map(([subject, held]) => ({
		accessLevel,
		assertor: REASONER,
		subject: { id: subject },
		step,
		results: held.map(({ test, field, verdict, proof }) => ({
			test: { id: `${HAIBUN_URN.test}${encodeURIComponent(test)}`, name: test, kind: TEST_CASE_KIND.check },
			result: { outcome: OUTCOME_OF_VERDICT[verdict], info: proof, ...(field === undefined ? {} : { pointers: [field] }) },
		})),
	}));
}

// X-DECISION: a shared test case, a waypoint's or a claim's, states what it tests alone and is shared by every assertion of it, whatever
// level each is written at, so it is held at the most widely read level of those that assert it. A writer at `level` reads it at its own
// level, which reads every more widely read level: where it reads the test case, the test case keeps the more widely read of the two
// levels, and where it doesn't, the test case is held at a narrower level or not at all, and the write states `level`, which the writer's
// assertion states the test at already. No assertion narrows it, and no record read at a level reaches it.
/** The level the shared test case `testCase` is written at by an assertion at `level`: the more widely read of `level` and the level the
 *  store holds it at, read at the writer's own level. */
export async function sharedTestCaseLevel(store: TRecordReader, testCase: TRecordName, level: AccessLevel): Promise<AccessLevel> {
	const held = await recordOf(store, testCase.label, testCase.id, AccessQuery.all);
	const heldAt = held === undefined ? level : statedLevel(held.accessLevel);
	return readMoreWidely(heldAt, level) ? heldAt : level;
}

/** What a correction writes through: a store that reads records, their versions and writes units, and the domains that declare each claim. */
export type TCorrectionPorts = { readonly store: TRecordReader & Pick<IQuadStore, "writeMany" | "versionOf">; readonly domains: TStaleRecordsPorts["domains"] };

/** A correction of a claim: the claim, why it doesn't hold, when, and the step that writes it. */
export type TCorrection = { readonly claim: TRecordName; readonly reason: string; readonly at: string; readonly step: string };

/** The field a correction names its claim through, as a refusal of the claim names it. */
const CLAIM_FIELD = "claim";

/**
 * Writes the correction of `claim`, the one writer of a correction: in one batch, an EARL assertion, made by the call's principal, of the
 * claim's subject, its CURIE, against its claim test case, with the outcome `failed`, the reason as what its result states and the claim as
 * the record its test read (`prov:used`), and, where a person writes it (`manual`), the claim's `invalidatedAtTime`. Each record of the
 * assertion is held at the claim's level, and the test case at the broadest level that asserts it (`sharedTestCaseLevel`). Returns the
 * assertion. Refuses a claim of a type that doesn't declare one, and a claim the caller doesn't read.
 */
// X-DECISION: an automatic caller's correction of another's claim, such as a model's, writes the `automatic` failed assertion alone and returns
// it, as the recall step's contract returns a correction: the assertion's mode states that it doesn't hold as the claim's correction, so the
// claim isn't marked, its badge doesn't show it, and a later automatic write of the claim isn't refused for it. An agent's disagreement
// stays readable as an assertion, which a refusal wouldn't keep.
export async function writeCorrection(ports: TCorrectionPorts, { claim, reason, at, step }: TCorrection): Promise<TRecordName> {
	const declaration = claimDeclarationOf(ports.domains, claim.label);
	if (declaration === undefined)
		throw new CausedRefusal(
			{ cause: REFUSAL_CAUSE.invalid, field: CLAIM_FIELD, issue: `${claim.label} doesn't declare a claim` },
			typeCollectionRemedy(claim.label),
			`${claim.label} doesn't declare a claim, so a ${claim.label} record isn't corrected. Correct a record of a type that declares one`,
		);
	const held = await recordOf(ports.store, claim.label, claim.id, AccessQuery.all);
	if (held === undefined) throw new CausedRefusal({ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: claim.label, id: claim.id } }, typeCollectionRemedy(claim.label));
	const level = AccessLevelSchema.parse(held.accessLevel);
	const values = claimValuesOf(
		declaration,
		(field) => held[field],
		(field) => referencedNames(held[field]),
	);
	const testCase = claimTestCase(claim.label, values);
	const testCaseLevel = await sharedTestCaseLevel(ports.store, testCase, level);
	const attribution = attributionInForce();
	const version = await ports.store.versionOf(claim);
	const subject = curieOf(claim);
	const { units, assertionIndices } = earlUnits(
		{
			accessLevel: level,
			subject: { id: subject, accessLevel: level },
			step,
			results: [
				{
					test: {
						id: testCase.id,
						name: `the ${claim.label} claim ${declaration.claim.key.map((field, n) => `${field} ${String(values[n])}`).join(", ")}`,
						kind: TEST_CASE_KIND.claim,
						accessLevel: testCaseLevel,
					},
					result: { outcome: EARL_OUTCOME.failed, info: reason },
					used: [referenceTo(claim.label, claim.id)],
				},
			],
		},
		undefined,
		attribution,
		at,
		stepAssertionIds(step),
	);
	// A person's correction marks the claim at the level it read. The assertion is written at the claim's level, so a reader of the
	// correction reads the claim it corrects.
	const recall: TUnitWrite[] =
		attribution.mode === EARL_MODE.manual
			? [{ verb: WRITE_VERB.update, node: { "@type": claim.label, [declaration.id]: claim.id, accessLevel: level, invalidatedAtTime: at }, version }]
			: [];
	const ids = await writeAll(ports.store, [...recall, ...units]);
	return { label: EARL_LABEL.assertion, id: itemAt(ids, recall.length + itemAt(assertionIndices, 0)) };
}

/**
 * Recalls the claim `claim` states for `reason`. A claim `caller` made, as an edge declared
 * `recallBy` names it, is removed, which writes no correction, whatever kind of call makes it. Another's claim is kept, and
 * `writeCorrection` writes its correction, which marks the claim where a person writes it.
 * Returns the correction, or the removed claim. Refuses a claim the caller doesn't read.
 */
export async function recallClaim(
	ports: TCorrectionPorts & { readonly store: Pick<IQuadStore, "remove"> },
	caller: string | undefined,
	correction: TCorrection,
): Promise<TRecordName> {
	const { claim } = correction;
	const held = await recordOf(ports.store, claim.label, claim.id, AccessQuery.all);
	if (held === undefined) throw new CausedRefusal({ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: claim.label, id: claim.id } }, typeCollectionRemedy(claim.label));
	const declaration = claimDeclarationOf(ports.domains, claim.label);
	const makers = declaration === undefined ? [] : recallRelsOf(declaration.edges).flatMap((rel) => referencedIds(held[rel]));
	if (caller === undefined || !makers.includes(caller)) return await writeCorrection(ports, correction);
	await ports.store.remove(claim);
	return claim;
}

/**
 * Writes the attestation `assertor` states of `record` against the record's quorum test case,
 * held at the record's level: made by the call's principal, or by `assertor` where the instance acts as itself, with the id of its subject,
 * its test, its assertor and its mode (`attestationId`), and with the signed request the call arrived as, which a count verifies again. One
 * principal attests one record once in each mode: an attestation the caller reads with that id is refused with the cause `lifecycle`, whose
 * remedy opens the record, and the store refuses an assertion of a quorum test case with another id. Returns the attestation.
 */
// X-DECISION: a second attestation is refused as `lifecycle`, the record's state for the principal being `attested` where the write requires
// `unattested`, since `quorum` states a count the write doesn't read.
export async function writeAttestation(
	store: TRecordReader & Pick<IQuadStore, "writeMany">,
	assertor: TEarlAssertions["assertor"],
	record: TRecordName,
	attested: TAttested,
	at: string,
): Promise<TRecordName> {
	const attribution = attributionInForce();
	const by = attribution.asItself ? assertor.id : attribution.principal;
	const { assertor: _assertor, ...asserted } = attestationAssertions(assertor, record, attested);
	const id = attestationId(curieOf(record), quorumTestCase(record).id, by, attribution.mode);
	if ((await recordOf(store, EARL_LABEL.assertion, id, AccessQuery.all)) !== undefined) {
		const address = { persistedAs: record.label, id: record.id };
		throw new CausedRefusal(
			{ cause: REFUSAL_CAUSE.lifecycle, record: address, state: ATTESTATION_STATE.attested, requires: [ATTESTATION_STATE.unattested] },
			individualRemedy(address),
			`${by} attested ${curieOf(record)} already, in ${id}, and a principal attests a record once. Open the record`,
		);
	}
	const signed = callSignedRequest();
	const set = { assertor, ...asserted };
	const leveled = leveledSet(await heldShared(store, [set]), set);
	const { units, assertionIndices } = earlUnits(leveled.asserted, leveled.assertor, attribution, at, () => id);
	const at0 = itemAt(assertionIndices, 0);
	const proved = signed === undefined ? units : units.map((unit, index) => (index === at0 ? { ...unit, node: { ...unit.node, signedRequest: canonicalJson(signed) } } : unit));
	const ids = await writeAll(store, proved);
	return { label: EARL_LABEL.assertion, id: itemAt(ids, at0) };
}

/** Reads the attestations of `record` the call in force reads: the assertions of the record against its quorum test case, each with
 *  its outcome, its `mode` and its `assertedBy`, which the quorum rule reads. Under `assuming`, the read composes the set's members. */
export async function attestationsOf(store: TRecordReader, record: TRecordName): Promise<TClaimAssertion[]> {
	const { id } = quorumTestCase(record);
	return (await assertionsOfTests(store, [id], [holdsOneOf(EARL_ASSERTION_EDGE.subject, [curieOf(record)])])).get(id) ?? [];
}
