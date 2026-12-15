/**
 * A clustered read that states a class expression for a type samples the records the expression selects, through the reads a graph query
 * makes: at most the records-per-class setting of them, with the type's cluster stating what the sample left out. A query at a level the
 * caller doesn't reach is refused by the cause a caller reads.
 */
import { CONFORMANCE_DOMAINS, CONFORMANCE_RELATIONS, CONFORMANCE_TYPES } from "@haibun/core/lib/test/quad-store-conformance.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { describe, expect, it } from "vitest";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { readerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { hasValue, manchesterOf } from "@haibun/core/lib/records/domains/class-expression.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "@haibun/core/lib/test/declared-types.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { TASK, TASK_DOMAINS, TASK_STATUS, taskNode } from "@haibun/core/lib/test/task-records.js";
import { RefusalError } from "@haibun/core/lib/domains/refusal-terms.js";
import { clusteredQuads } from "./graph-source.js";

async function held() {
	const store = storeOfDomains(TASK_DOMAINS, OPEN_TEST_LEVELS);
	for (const [id, status] of [
		["a", "open"],
		["b", "open"],
		["c", "done"],
	] as const)
		await store.merge(taskNode(id, status));
	const world = { ...getDefaultWorld(), domains: mapDefinitionsToDomains(TASK_DOMAINS, resolveOrigin) };
	world.shared.getStore = () => store;
	return world;
}
const asked = (perTypeLimit: number, accessLevel: typeof AccessQuery.all | typeof Access.private = AccessQuery.all) => ({
	perTypeLimit,
	accessLevel,
	queries: { [TASK]: manchesterOf(hasValue(TASK_STATUS, "open")) },
});
const refusalOf = async (call: Promise<unknown>): Promise<RefusalError> => {
	const thrown = await call.then(
		() => undefined,
		(error: unknown) => error,
	);
	if (!(thrown instanceof RefusalError)) throw new Error(`expected a refusal, and the call ${thrown === undefined ? "returned" : `threw ${String(thrown)}`}`);
	return thrown;
};

describe("a clustered read with a query for a type", () => {
	it("samples the records the query selects, and its cluster counts every record of the type", async () => {
		const { clusters } = await clusteredQuads(await held(), asked(10));
		const cluster = clusters.find(({ type }) => type === TASK);
		expect([...(cluster?.sampledSubjects ?? [])].sort()).toEqual(["a", "b"]);
		expect(cluster).toMatchObject({ totalCount: 3, omittedCount: 1 });
	});

	it("samples every record of a type it states no query for", async () => {
		const { clusters } = await clusteredQuads(await held(), { perTypeLimit: 10, accessLevel: AccessQuery.all });
		expect([...(clusters.find(({ type }) => type === TASK)?.sampledSubjects ?? [])].sort()).toEqual(["a", "b", "c"]);
	});

	it("samples the setting's count of a selection wider than the setting, and states what the sample leaves out", async () => {
		// The selection isn't refused for being wider than the setting: the view draws the setting's count of it, and its cluster
		// counts the rest, which is how the "+N more" node reaches them.
		const { clusters } = await clusteredQuads(await held(), asked(1));
		const cluster = clusters.find(({ type }) => type === TASK);
		expect(cluster?.sampledSubjects, "the sample holds one of the two records the query selects").toHaveLength(1);
		expect(cluster, "the type's records the sample leaves out are the ones it states").toMatchObject({ totalCount: 3, omittedCount: 2 });
	});

	it("takes that count as it does without a query: a record before its parts, each part it leaves out counted under it", async () => {
		const { issue: ISSUE } = CONFORMANCE_TYPES;
		const domains = Object.values(CONFORMANCE_DOMAINS);
		const store = storeOfDomains(domains, OPEN_TEST_LEVELS);
		const issue = (id: string, generatedAtTime: string, more: Record<string, unknown> = {}) =>
			store.merge({ "@type": ISSUE, id, status: "open", generatedAtTime, accessLevel: Access.public, ...more });
		await issue("whole", "2026-12-10T00:00:00.000Z");
		// The part is newer than its whole, so a read of the selection returns it first.
		await issue("part", "2026-12-11T00:00:00.000Z", { [CONFORMANCE_RELATIONS.partOf]: referenceTo(ISSUE, "whole") });
		const world = { ...getDefaultWorld(), domains: mapDefinitionsToDomains(domains, resolveOrigin) };
		world.shared.getStore = () => store;
		const { clusters } = await clusteredQuads(world, { perTypeLimit: 1, accessLevel: AccessQuery.all, queries: { [ISSUE]: manchesterOf(hasValue("status", "open")) } });
		expect(clusters.find(({ type }) => type === ISSUE)).toMatchObject({ sampledSubjects: ["whole"], omittedUnder: { whole: 1 } });
	});

	it("refuses a query at a level the caller's reading doesn't reach", async () => {
		const world = await held();
		const refused = await refusalOf(runInCall(readerAt(Access.public), () => clusteredQuads(world, asked(10, Access.private))));
		expect(refused.refused).toEqual({ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.accessLevel, stated: Access.private, held: Access.public });
	});
});
