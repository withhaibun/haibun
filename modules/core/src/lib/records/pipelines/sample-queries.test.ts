/**
 * The records a clustered read samples of the types a caller states a query of: the ids the query selects, the sample the read takes of a
 * selection wider than the records-per-class setting, the refusal of a query that selects more records than a page holds, and of a read at
 * a level the caller doesn't reach, each with the typed fields a caller reads.
 */
import { describe, expect, it } from "vitest";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { Access, AccessQuery } from "../../domains/resources.js";
import { readerAt, runInCall } from "../../domains/capability-context.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { hasValue, manchesterOf } from "../domains/class-expression.js";
import { TASK, TASK_DOMAINS, TASK_STATUS, taskNode } from "../../test/task-records.js";
import { getDefaultWorld } from "../../test/lib.js";
import { CausedRefusal } from "../../transport/domains/rpc-wire.js";
import { queriedRecords } from "./sample-queries.js";
import type { TRecordReader } from "./record-reads.js";

async function held() {
	const store = storeOfDomains(TASK_DOMAINS, OPEN_TEST_LEVELS);
	for (const [id, status] of [
		["a", "open"],
		["b", "open"],
		["c", "done"],
	] as const)
		await store.merge(taskNode(id, status));
	const world = { ...getDefaultWorld(), domains: mapDefinitionsToDomains(TASK_DOMAINS, resolveOrigin) };
	return { world, store };
}
const asked = (perTypeLimit: number, status = "open") => ({ perTypeLimit, accessLevel: AccessQuery.all, queries: { [TASK]: manchesterOf(hasValue(TASK_STATUS, status)) } });
/** A reader of a type that holds `total` records: every page is handed back whole, so a selection past a page is read without holding
 *  `total` records in the test. The ids ascend, as a keyset read returns them. */
const readerHolding = (total: number): TRecordReader => ({
	readRecords: async ({ bound }) => ({
		vertices: Array.from({ length: Math.min(bound.limit, total) }, (_, n) => ({ id: `task-${String(n).padStart(6, "0")}` })),
		total,
		saturated: false,
		order: [],
	}),
});
/** The refusal a call throws, which a caller reads by its typed fields. */
const refusalOf = async (call: Promise<unknown>): Promise<CausedRefusal> => {
	const thrown = await call.then(
		() => undefined,
		(error: unknown) => error,
	);
	if (!(thrown instanceof CausedRefusal)) throw new Error(`expected a refusal, and the call ${thrown === undefined ? "returned" : `threw ${String(thrown)}`}`);
	return thrown;
};

describe("queriedRecords", () => {
	it("returns the ids of the records each type's query selects", async () => {
		const { world, store } = await held();
		const read = await queriedRecords(world, store, asked(10));
		expect(Object.fromEntries(Object.entries(read).map(([label, ids]) => [label, [...ids].sort()]))).toEqual({ [TASK]: ["a", "b"] });
	});

	it("takes the setting's count of a selection wider than the setting, rather than refuse it", async () => {
		const { world, store } = await held();
		const sample = [...((await queriedRecords(world, store, asked(1)))[TASK] ?? [])];
		expect(sample, "the read returns one record of the two the query selects, the setting's count").toHaveLength(1);
		expect(["a", "b"], "the record it returns is one the query selects, in the order the read returns them").toContain(sample[0]);
	});

	it("refuses a query that selects more records than a page holds, with the count it selected and the bound", async () => {
		const { world } = await held();
		const refused = await refusalOf(queriedRecords(world, readerHolding(MAX_PAGE_ROWS + 1), asked(10)));
		expect(refused.refused).toEqual({ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: String(MAX_PAGE_ROWS + 1), held: String(MAX_PAGE_ROWS) });
	});

	it("refuses an expression that doesn't compile, naming the type's query as the field to correct", async () => {
		const { world, store } = await held();
		const refused = await refusalOf(queriedRecords(world, store, { ...asked(10), queries: { [TASK]: "not an expression (" } }));
		expect(refused.refused).toMatchObject({ cause: REFUSAL_CAUSE.invalid, field: `queries.${TASK}` });
	});

	it("refuses a read at a level the caller's reading doesn't reach, with the level it states and the level it holds", async () => {
		const { world, store } = await held();
		const refused = await refusalOf(runInCall(readerAt(Access.public), () => queriedRecords(world, store, { ...asked(10), accessLevel: Access.private })));
		expect(refused.refused).toEqual({ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.accessLevel, stated: Access.private, held: Access.public });
	});

	it("reads at every level a public reader reaches, and the reader's ceiling keeps a private record out", async () => {
		const { world, store } = await held();
		await store.merge({ ...taskNode("p", "open"), accessLevel: Access.private });
		const read = await runInCall(readerAt(Access.public), () => queriedRecords(world, store, asked(10)));
		expect([...(read[TASK] ?? [])].sort()).toEqual(["a", "b"]);
		const own = await queriedRecords(world, store, asked(10));
		expect([...(own[TASK] ?? [])].sort(), "actuality's own read, which no ceiling bounds, holds the private record").toEqual(["a", "b", "p"]);
	});
});
