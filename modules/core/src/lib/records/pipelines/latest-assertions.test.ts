/** The latest assertion of each test of a set, however many assertions the store holds of them, and what the read leaves out. */
import { describe, expect, it } from "vitest";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { Access } from "../../domains/resources.js";
import { runAsInstance } from "../../domains/capability-context.js";
import { EARL_ASSERTION_EDGE, EARL_OUTCOME, earlDomainDefinitions, TEST_CASE_KIND, waypointTestCase } from "../../domains/earl.js";
import { referencedNames } from "../domains/unit.js";
import { writeEarlAssertions } from "./earl-assertions.js";
import { latestAssertionRecords } from "./latest-assertions.js";

const testNamed = (name: string) => ({ id: waypointTestCase(name).id, name, kind: TEST_CASE_KIND.waypoint });
const FREQUENT = testNamed("the door is open");
const SELDOM = testNamed("the roof is dry");
const START = Date.parse("2026-12-06T00:00:00.000Z");
const at = (minute: number) => new Date(START + minute * 60_000).toISOString();

/** A store that holds one assertion of `SELDOM` and then `count` of `FREQUENT`, one a minute, and counts the reads made of it. */
async function storeOf(count: number) {
	const store = storeOfDomains(earlDomainDefinitions, OPEN_TEST_LEVELS);
	const assertOf = (test: typeof FREQUENT, minute: number) =>
		runAsInstance(() =>
			writeEarlAssertions(
				store,
				{
					accessLevel: Access.private,
					assertor: { id: "urn:test:actuality", name: "the test's actuality" },
					subject: { id: "urn:test:config" },
					step: `step ${minute}`,
					results: [{ test, result: { outcome: EARL_OUTCOME.passed } }],
				},
				at(minute),
			),
		);
	await assertOf(SELDOM, 0);
	for (let minute = 1; minute <= count; minute++) await assertOf(FREQUENT, minute);
	const reads = { count: 0 };
	const counted = {
		readRecords: (query: Parameters<typeof store.readRecords>[0]) => {
			reads.count += 1;
			return store.readRecords(query);
		},
	};
	return { store: counted, reads };
}
const timesOf = (latest: ReadonlyMap<string, Record<string, unknown>>) => new Map([...latest].map(([test, vertex]) => [test, vertex.generatedAtTime]));

describe("latestAssertionRecords", () => {
	it("reads the latest assertion of each test, also of one whose assertion is older than a page of another's", async () => {
		const { store, reads } = await storeOf(130);
		expect(timesOf(await latestAssertionRecords(store, [FREQUENT.id, SELDOM.id]))).toEqual(
			new Map([
				[FREQUENT.id, at(130)],
				[SELDOM.id, at(0)],
			]),
		);
		expect(reads.count, "one page of both, and one of the test the first didn't hold").toBe(2);
	});

	it("reads on past assertions that don't stand, and leaves out a test without one that does", async () => {
		const { store } = await storeOf(130);
		const early = (vertex: Readonly<Record<string, unknown>>) => String(vertex.generatedAtTime) <= at(5);
		expect(timesOf(await latestAssertionRecords(store, [FREQUENT.id], early))).toEqual(new Map([[FREQUENT.id, at(5)]]));
		expect(await latestAssertionRecords(store, [FREQUENT.id], () => false)).toEqual(new Map());
	});

	it("doesn't read the store for no tests, and returns each record with its result", async () => {
		const { store, reads } = await storeOf(1);
		expect(await latestAssertionRecords(store, [])).toEqual(new Map());
		expect(reads.count).toBe(0);
		const [latest] = (await latestAssertionRecords(store, [FREQUENT.id])).values();
		expect(referencedNames(latest?.[EARL_ASSERTION_EDGE.result])).toHaveLength(1);
	});
});
