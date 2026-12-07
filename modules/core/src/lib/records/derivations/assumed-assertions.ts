/**
 * The EARL assertions a read under `assuming {set}, {statements}` returns: the stored assertions composed with an assertion set's
 * members (Slice 5 part 2). Each member reads as an Assertion that owns its TestResult, whose id is the set's CURIE and the member's
 * index, made by the set's maker with the set's `testMode`, at the set's level and time, and part of the set through `assumedIn`. A set
 * `inAdditionTo` adds its members to the stored assertions. A set `inPlaceOf` also leaves out each stored assertion whose subject and
 * test case a member names, with the result it owns, so the member alone states that test of that subject.
 */
import { ASSUMING_MODE, EARL_ASSERTION_EDGE, EARL_LABEL, type TAssumedSet } from "../../domains/earl.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { matchesQuadPattern, type TQuad, type TQuadPattern } from "../../steps/domains/quad-types.js";
import { curieOf, type TRecordName } from "../domains/unit.js";
import { recordKeyOf } from "./read-records.js";

/** The fields of an assertion and of a result a member writes, by the names the EARL types' schemas state. */
const MEMBER_FIELD = { id: "id", mode: "mode", outcome: "outcome", info: "info", generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel } as const;

// X-DECISION: a member's assertion id is the set's CURIE and its index, so each member reads as one stable record of its set.
/** The id of the assertion the member at `index` of the set `set` reads as. */
export const assumedAssertionId = (set: TRecordName, index: number): string => `${curieOf(set)}#${index}`;

/** The id of the result the assertion of the member at `index` of the set `set` owns. */
const assumedResultId = (set: TRecordName, index: number): string => `${assumedAssertionId(set, index)} result`;

/** Returns the quads of the assertions and the results the members of `assumed` read as, at the set's level and time. */
export function assumedQuads({ set, members, maker, testMode, accessLevel, generatedAtTime }: TAssumedSet): TQuad[] {
	const timestamp = Date.parse(generatedAtTime);
	if (Number.isNaN(timestamp)) throw new Error(`the assertion set ${set.id} states its generatedAtTime as ${generatedAtTime}, which isn't a time`);
	const quad = (namedGraph: string, subject: string, predicate: string, object: unknown, objectType?: string): TQuad => ({
		namedGraph,
		subject,
		predicate,
		object,
		timestamp,
		accessLevel,
		...(objectType === undefined ? {} : { objectType }),
	});
	const level = LinkRelations.ACCESS_LEVEL.rel;
	return members.flatMap(({ subject, test, outcome, info }, index) => {
		const id = assumedAssertionId(set, index);
		const result = assumedResultId(set, index);
		const assertion = (predicate: string, object: unknown, objectType?: string) => quad(EARL_LABEL.assertion, id, predicate, object, objectType);
		const resulted = (predicate: string, object: unknown) => quad(EARL_LABEL.testResult, result, predicate, object);
		return [
			assertion(MEMBER_FIELD.id, id),
			assertion(MEMBER_FIELD.mode, testMode),
			assertion(MEMBER_FIELD.generatedAtTime, generatedAtTime),
			assertion(level, accessLevel),
			assertion(EARL_ASSERTION_EDGE.assertedBy, maker.id, maker.label),
			assertion(EARL_ASSERTION_EDGE.subject, subject, EARL_LABEL.testSubject),
			assertion(EARL_ASSERTION_EDGE.test, test, EARL_LABEL.testCase),
			assertion(EARL_ASSERTION_EDGE.result, result, EARL_LABEL.testResult),
			assertion(EARL_ASSERTION_EDGE.assumedIn, set.id, set.label),
			resulted(MEMBER_FIELD.id, result),
			resulted(MEMBER_FIELD.outcome, outcome),
			resulted(MEMBER_FIELD.info, info),
			resulted(MEMBER_FIELD.generatedAtTime, generatedAtTime),
			resulted(level, accessLevel),
		];
	});
}

/** The subject of each member of `assumed` that a stored assertion's subject edge names where the set replaces it: each member's for a
 *  set `inPlaceOf`, and none for one `inAdditionTo`. */
export const replacedSubjects = ({ mode, members }: TAssumedSet): string[] => (mode === ASSUMING_MODE.inPlaceOf ? [...new Set(members.map(({ subject }) => subject))] : []);

/** The pattern of the quads of the stored assertions whose subject edge names `subject`, which `replacedRecords` reads. */
export const assertionsOfSubject = (subject: string): TQuadPattern => ({ namedGraph: EARL_LABEL.assertion, predicate: EARL_ASSERTION_EDGE.subject, object: subject });

/**
 * Returns the keys (`recordKeyOf`) of the stored records `assumed` replaces: each stored Assertion whose subject and test case edges a
 * member names, and the TestResult it owns. `assertionQuads` returns the quads of the stored assertion `id`, and `ofSubject` the stored
 * assertions whose subject edge names a subject, by the pattern `assertionsOfSubject` states. A set `inAdditionTo` replaces none.
 */
export function replacedRecords(assumed: TAssumedSet, ofSubject: (pattern: TQuadPattern) => readonly TQuad[], assertionQuads: (id: string) => readonly TQuad[]): Set<string> {
	const replaced = new Set<string>();
	for (const subject of replacedSubjects(assumed)) {
		const tests = new Set(assumed.members.filter((member) => member.subject === subject).map(({ test }) => test));
		for (const { subject: id } of ofSubject(assertionsOfSubject(subject))) {
			const quads = assertionQuads(id);
			if (!quads.some(({ predicate, object }) => predicate === EARL_ASSERTION_EDGE.test && tests.has(String(object)))) continue;
			replaced.add(recordKeyOf(EARL_LABEL.assertion, id));
			for (const { predicate, object, objectType } of quads) if (predicate === EARL_ASSERTION_EDGE.result) replaced.add(recordKeyOf(String(objectType), String(object)));
		}
	}
	return replaced;
}

/** Whether a read of `pattern` may return a quad of an assertion or a result, which a set composes: one that names either graph, or none. */
export const readsAssertions = ({ namedGraph }: TQuadPattern): boolean => namedGraph === undefined || namedGraph === EARL_LABEL.assertion || namedGraph === EARL_LABEL.testResult;

/** Returns `held`, the stored quads a read of `pattern` matched, composed with `assumed`: without the quads of each record `replaced`
 *  names (`replacedRecords`), and with each quad of the members that `pattern` matches. */
export function composedQuads(held: readonly TQuad[], pattern: TQuadPattern, assumed: TAssumedSet, replaced: ReadonlySet<string>): TQuad[] {
	const kept = replaced.size === 0 ? held : held.filter(({ namedGraph, subject }) => !replaced.has(recordKeyOf(namedGraph, subject)));
	return [...kept, ...assumedQuads(assumed).filter((quad) => matchesQuadPattern(quad, pattern))];
}
