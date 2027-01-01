/** The latest assertion of each test of a set, however many assertions the store holds of them, and what the read leaves out. */
import { HAIBUN_URN } from "../../domains/vocabularies.js";
import { describe, expect, it } from "vitest";
import { inTestCallOf, OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { Access } from "../../domains/resources.js";
import { callerAt, RUN_AUTHORITY, runAsInstance } from "../../domains/capability-context.js";
import { EARL_ASSERTION_EDGE, EARL_OUTCOME, earlDomainDefinitions, TEST_CASE_KIND, waypointTestCase, type TNamedTest } from "../../domains/earl.js";
import { referencedNames } from "../domains/unit.js";
import { writeEarlAssertions } from "./earl-assertions.js";
import { latestAssertionRecords } from "./latest-assertions.js";

const testNamed = (name: string) => ({ id: waypointTestCase(name).id, name, kind: TEST_CASE_KIND.waypoint });
const FREQUENT = testNamed("the door is open");
const SELDOM = testNamed("the roof is dry");
const START = Date.parse("2026-12-06T00:00:00.000Z");
const at = (minute: number) => new Date(START + minute * 60_000).toISOString();

/** The assertion of `test` that `assertor` makes. */
const assertionOf = (test: TNamedTest, step: string, assertor = { id: HAIBUN_URN.actuality as string, name: "the test's actuality" }) => ({
	accessLevel: Access.confidential,
	assertor,
	subject: { id: "urn:test:config" },
	step,
	results: [{ test, result: { outcome: EARL_OUTCOME.passed } }],
});

/** A store that holds one assertion of `SELDOM` and then `count` of `FREQUENT`, one a minute, and counts the reads made of it. */
async function storeOf(count: number) {
	const store = storeOfDomains(earlDomainDefinitions, OPEN_TEST_LEVELS);
	const assertOf = (test: typeof FREQUENT, minute: number) => runAsInstance(() => writeEarlAssertions(store, assertionOf(test, `step ${minute}`), at(minute)));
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
		expect(reads.count, "the test cases, one page of both, and one of the test the first didn't hold").toBe(3);
	});

	it("reads past another principal's assertions of a test that this instance alone tests, and takes them of another test", async () => {
		const store = storeOfDomains(earlDomainDefinitions, OPEN_TEST_LEVELS);
		const guest = callerAt({ held: RUN_AUTHORITY, principal: "did:key:zGuest" });
		const check = { id: "urn:test:check", name: "a check", kind: TEST_CASE_KIND.check };
		await runAsInstance(() => writeEarlAssertions(store, assertionOf(FREQUENT, "step 1"), at(1)));
		for (let minute = 2; minute <= 130; minute++) await inTestCallOf(guest, () => writeEarlAssertions(store, assertionOf(FREQUENT, `step ${minute}`), at(minute)));
		for (const test of [SELDOM, check]) await inTestCallOf(guest, () => writeEarlAssertions(store, assertionOf(test, "step 1"), at(1)));
		expect(timesOf(await latestAssertionRecords(store, [FREQUENT.id, SELDOM.id, check.id]))).toEqual(
			new Map([
				[FREQUENT.id, at(1)],
				[check.id, at(1)],
			]),
		);
	});

	it("doesn't read the store for no tests, and returns each record with its result", async () => {
		const { store, reads } = await storeOf(1);
		expect(await latestAssertionRecords(store, [])).toEqual(new Map());
		expect(reads.count).toBe(0);
		const [latest] = (await latestAssertionRecords(store, [FREQUENT.id])).values();
		expect(referencedNames(latest?.[EARL_ASSERTION_EDGE.result])).toHaveLength(1);
	});
});
