/**
 * Records what an assertor states of a subject as EARL assertions (EARL 1.0, https://www.w3.org/TR/EARL10-Schema/): each result
 * an assertion the step made, linked to the assertor, the subject, the test case and the result.
 */
import { EARL_ASSERTION_EDGE, EARL_LABEL, EARL_MODE, EARL_RESULT_EDGE, OUTCOME_OF_VERDICT, waypointTestCase, type TEarlAssertions } from "../../domains/earl.js";
import type { TAssumedClaim } from "../domains/claim.js";
import { SEQ_PATH_LABEL } from "../../domains/resources.js";
import { curieOf, referenceTo, WRITE_VERB, type TUnitWrite } from "../domains/unit.js";
import { writeAll } from "./write-many.js";
import { itemAt } from "../../domains/item-at.js";
import type { IQuadStore } from "../../steps/ports.js";
import { AccessQuery, statedLevel, type AccessLevel } from "../../domains/access-levels.js";
import { broadestOf } from "../../domains/domain-topology.js";
import { recordOf, type TRecordReader } from "./record-reads.js";

/** The units that record what an assertor states of a subject at `generatedAtTime` (an ISO time), each record stating that time,
 *  and the index of each assertion's unit among them. */
function earlUnits({ assertor, subject, mode, step, results }: TEarlAssertions, generatedAtTime: string): { units: TUnitWrite[]; assertionIndices: number[] } {
	const units: TUnitWrite[] = [
		{ verb: WRITE_VERB.merge, node: { "@type": EARL_LABEL.assertor, ...assertor, generatedAtTime } },
		{ verb: WRITE_VERB.merge, node: { "@type": EARL_LABEL.testSubject, ...subject, generatedAtTime } },
	];
	const assertionIndices: number[] = [];
	for (const {
		test,
		result: { pointers, ...resultFields },
		used,
	} of results) {
		// One assertion states one subject's result against one test case in one step.
		const id = `${step} ${subject.id} ${test.id}`;
		// The assertion owns its result, so it is written with it in one unit, after the test case it names.
		units.push({ verb: WRITE_VERB.merge, node: { "@type": EARL_LABEL.testCase, ...test, generatedAtTime } });
		assertionIndices.push(units.length);
		units.push({
			verb: WRITE_VERB.create,
			node: {
				"@type": EARL_LABEL.assertion,
				id,
				mode,
				generatedAtTime,
				[EARL_ASSERTION_EDGE.assertedBy]: referenceTo(EARL_LABEL.assertor, assertor.id),
				[EARL_ASSERTION_EDGE.subject]: referenceTo(EARL_LABEL.testSubject, subject.id),
				[EARL_ASSERTION_EDGE.test]: referenceTo(EARL_LABEL.testCase, test.id),
				[EARL_ASSERTION_EDGE.result]: {
					...resultFields,
					id: `${id} result`,
					generatedAtTime,
					...(pointers && pointers.length > 0
						? { [EARL_RESULT_EDGE.pointer]: pointers.map((expression, p) => ({ "@type": EARL_LABEL.pointer, id: `${id} pointer ${p}`, expression, generatedAtTime })) }
						: {}),
				},
				[EARL_ASSERTION_EDGE.wasGeneratedBy]: referenceTo(SEQ_PATH_LABEL, step),
				...(used === undefined ? {} : { [EARL_ASSERTION_EDGE.used]: [...used] }),
			},
		});
	}
	return { units, assertionIndices };
}

/** Records what each assertor states of each subject at `at` (an ISO time) in one batch, in one transaction where the store offers
 *  one: each result as an assertion the step made, linked to the assertor, the subject, the test case and the result. Returns the
 *  assertions' ids of each set of assertions, in their order, each of the step, the subject and the test case. */
export async function writeEachEarlAssertions(store: Pick<IQuadStore, "writeMany">, sets: readonly TEarlAssertions[], at: string): Promise<string[][]> {
	const made = sets.map((set) => earlUnits(set, at));
	const ids = await writeAll(
		store,
		made.flatMap(({ units }) => units),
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
export async function writeEarlAssertions(store: Pick<IQuadStore, "writeMany">, assertions: TEarlAssertions, at: string): Promise<string[]> {
	return itemAt(await writeEachEarlAssertions(store, [assertions], at), 0);
}

/** The assertor of the claims about the records a step whose products are assumed wrote: actuality's reasoner. */
const REASONER = { id: "urn:haibun:reasoner", name: "haibun's reasoner, under the rules of OWL 2 RL" };

/** Returns the claims about the records a step wrote as EARL assertions the step made, one set for each record: the record by its
 *  typed CURIE as the subject, each claim's test as its test case, its verdict as the outcome, its proof as what the result states,
 *  and the field a claim is of as where in the subject the result applies. */
export function claimAssertions(step: string, claims: readonly TAssumedClaim[]): TEarlAssertions[] {
	return [...Map.groupBy(claims, ({ subject }) => curieOf(subject))].map(([subject, held]) => ({
		assertor: REASONER,
		subject: { id: subject },
		mode: EARL_MODE.automatic,
		step,
		results: held.map(({ test, field, verdict, proof }) => ({
			test: { id: `urn:haibun:test:${encodeURIComponent(test)}`, name: test },
			result: { outcome: OUTCOME_OF_VERDICT[verdict], info: proof, ...(field === undefined ? {} : { pointers: [field] }) },
		})),
	}));
}

// X-DECISION: a waypoint's test case states its outcome alone and is shared by every assertion of the waypoint, whatever level each is
// written at, so it is held at the broadest level of those that assert it. A writer at `level` reads it at its own level, which reads
// every broader level: where it reads the test case, the test case keeps the broader of the two levels, and where it doesn't, the test
// case is held at a narrower level or not at all, and the write states `level`, which the writer's assertion states the outcome at
// already. No assertion narrows it, and no record read at a level reaches it.
/** The level the test case of the waypoint `outcome` is written at by an assertion at `level`: the broader of `level` and the level the
 *  store holds it at, read at the writer's own level. */
export async function waypointTestCaseLevel(store: TRecordReader, outcome: string, level: AccessLevel): Promise<AccessLevel> {
	const held = await recordOf(store, EARL_LABEL.testCase, waypointTestCase(outcome).id, AccessQuery.all);
	return held === undefined ? level : broadestOf([statedLevel(held.accessLevel), level]);
}
