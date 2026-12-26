/**
 * The latest EARL assertion of each test of a set. A test gains an assertion each time it is evaluated, and the store keeps each, so the
 * read orders them latest first and reads on only for the tests it hasn't found yet, however many assertions the store holds.
 */
import { AccessQuery } from "../../domains/access-levels.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, INSTANCE_ASSERTORS, INSTANCE_TESTED_KINDS } from "../../domains/earl.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { SORT_ORDER } from "../../domains/type-fields.js";
import { holdsOneOf, pageBound } from "../../steps/domains/quad-types.js";
import { curieOf, referencedIds, referencedNames, type TRecordName } from "../domains/unit.js";
import { recordsNamed, type TRecordReader } from "./record-reads.js";

/** The fewest assertions one page holds. */
const LEAST_PAGE = 100;
/** How many assertions of each test the first page holds at most, on average, so one page holds each test's latest where the tests were
 *  evaluated together. */
const PER_TEST = 2;

/** Whether `vertex`, an assertion of the test it names, states the test's verdict. An assertion of a test that this instance alone tests states it where the instance made the assertion, or
 *  where the caller assumes it. A test whose kind the call doesn't read is taken as one of those, and an assertion whose assertor the call doesn't read states none. */
const statesVerdict = (vertex: Readonly<Record<string, unknown>>, testCase: Readonly<Record<string, unknown>> | undefined): boolean => {
	const [by] = referencedIds(vertex[EARL_ASSERTION_EDGE.assertedBy]);
	if (by === undefined) return false;
	const othersTest = testCase !== undefined && !INSTANCE_TESTED_KINDS.has(testCase.kind);
	return othersTest || INSTANCE_ASSERTORS.has(by) || referencedIds(vertex[EARL_ASSERTION_EDGE.assumedIn]).length > 0;
};

/**
 * Reads the latest assertion of each test of `tests` that states the test's verdict (`statesVerdict`) and a result, by the test's id, as the call in force
 * reads them: the one reader of which assertion judges a test. Each page reads the assertions of the tests not found yet, latest first, and is twice the size of the page before it. A page
 * that finds no test is followed by the page after it, so the read ends once each test is found or the store holds no more.
 */
export async function latestAssertionRecords(store: TRecordReader, tests: readonly string[]): Promise<Map<string, Record<string, unknown>>> {
	const latest = new Map<string, Record<string, unknown>>();
	let sought = [...new Set(tests)];
	const testNamed = (id: string): TRecordName => ({ label: EARL_LABEL.testCase, id });
	const testCases = await recordsNamed(store, sought.map(testNamed), AccessQuery.all, ["kind"]);
	let size = Math.min(Math.max(LEAST_PAGE, sought.length * PER_TEST), MAX_PAGE_ROWS);
	let offset = 0;
	while (sought.length > 0) {
		const { vertices } = await store.readRecords({
			label: EARL_LABEL.assertion,
			filters: [holdsOneOf(EARL_ASSERTION_EDGE.test, sought)],
			sortBy: LinkRelations.GENERATED_AT_TIME.rel,
			sortOrder: SORT_ORDER.desc,
			offset,
			bound: pageBound(size),
			skipCount: true,
			accessLevel: AccessQuery.all,
		});
		for (const vertex of vertices) {
			const [test] = referencedNames(vertex[EARL_ASSERTION_EDGE.test]);
			const [result] = referencedNames(vertex[EARL_ASSERTION_EDGE.result]);
			if (test !== undefined && result !== undefined && !latest.has(test.id) && statesVerdict(vertex, testCases.get(curieOf(test)))) latest.set(test.id, vertex);
		}
		if (vertices.length < size) break;
		const left = sought.filter((test) => !latest.has(test));
		offset = left.length < sought.length ? 0 : offset + size;
		sought = left;
		size = Math.min(size * 2, MAX_PAGE_ROWS);
	}
	return latest;
}
