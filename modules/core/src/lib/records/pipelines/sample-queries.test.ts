/**
 * The records a clustered read samples of the types a caller states a query of: the ids the query selects, all of them, from which the
 * store takes the records-per-class setting, the refusal of a query that selects more records than a page holds, and of a read at
 * a level the caller doesn't reach, each with the typed fields a caller reads.
 */
import { describe, expect, it } from "vitest";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { Access } from "../../domains/resources.js";
import { readerAt, runInCall } from "../../domains/capability-context.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { hasValue, manchesterOf } from "../domains/class-expression.js";
import { TASK, TASK_DOMAINS, TASK_STATUS, taskNode } from "../../test/task-records.js";
import { getDefaultWorld } from "../../test/lib.js";
import { CausedRefusal } from "../../transport/domains/rpc-wire.js";
import { TIME_BASIS, WINDOW_BY } from "../domains/time-window.js";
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
const asked = (status = "open") => ({ [TASK]: manchesterOf(hasValue(TASK_STATUS, status)) });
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
		const read = await queriedRecords(world, store, asked());
		expect(Object.fromEntries(Object.entries(read).map(([label, { ids }]) => [label, [...ids].sort()]))).toEqual({ [TASK]: ["a", "b"] });
	});

	it("selects the records of the sample's window, so a page's bound counts those alone", async () => {
		const { world, store } = await held();
		await store.merge({ ...taskNode("late", "open"), generatedAtTime: "2026-12-16T00:00:00.000Z" });
		const window = { by: WINDOW_BY.written, basis: TIME_BASIS.generated, from: "2026-12-15T00:00:00.000Z" };
		expect((await queriedRecords(world, store, asked(), window))[TASK]?.ids).toEqual(["late"]);
	});

	it("refuses a query that selects more records than a page holds, with the count it selected and the bound", async () => {
		const { world } = await held();
		const refused = await refusalOf(queriedRecords(world, readerHolding(MAX_PAGE_ROWS + 1), asked()));
		expect(refused.refused).toEqual({ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: String(MAX_PAGE_ROWS + 1), held: String(MAX_PAGE_ROWS) });
	});

	it("refuses an expression that doesn't compile, naming the type's query as the field to correct", async () => {
		const { world, store } = await held();
		const refused = await refusalOf(queriedRecords(world, store, { [TASK]: "not an expression (" }));
		expect(refused.refused).toMatchObject({ cause: REFUSAL_CAUSE.invalid, field: `queries.${TASK}` });
	});

	it("reads at every level an unrestricted reader reaches, and the reader's ceiling keeps a confidential record out", async () => {
		const { world, store } = await held();
		await store.merge({ ...taskNode("p", "open"), accessLevel: Access.confidential });
		const read = await runInCall(readerAt(Access.unrestricted), () => queriedRecords(world, store, asked()));
		expect([...(read[TASK]?.ids ?? [])].sort()).toEqual(["a", "b"]);
		const own = await queriedRecords(world, store, asked());
		expect([...(own[TASK]?.ids ?? [])].sort(), "actuality's own read, which no ceiling bounds, holds the confidential record").toEqual(["a", "b", "p"]);
	});
});
