/**
 * The records a clustered read samples of the types a caller states a query of: the ids the query selects, the refusal of a query that
 * selects more than the sample's bound, and of a read at a level the caller doesn't reach, each with the typed fields a caller reads.
 */
import { describe, expect, it } from "vitest";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { Access, AccessQuery } from "../../domains/resources.js";
import { readerAt, runInCall } from "../../domains/capability-context.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { hasValue, manchesterOf } from "../domains/class-expression.js";
import { TASK, TASK_DOMAINS, TASK_STATUS, taskNode } from "../../test/task-records.js";
import { getDefaultWorld } from "../../test/lib.js";
import { CausedRefusal } from "../../transport/domains/rpc-wire.js";
import { queriedRecords } from "./sample-queries.js";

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

	it("refuses a query that selects more records than the bound, with the count it selected and the bound", async () => {
		const { world, store } = await held();
		const refused = await refusalOf(queriedRecords(world, store, asked(1)));
		expect(refused.refused).toEqual({ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: "2", held: "1" });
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
