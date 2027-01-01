/**
 * A clustered read that states a class expression for a type samples the records the expression selects, through the reads a graph query
 * makes: at most the records-per-class setting of them, with the type's cluster stating what the sample left out. A query at a level the
 * caller doesn't reach is refused by the cause a caller reads. A sample, and the axioms of a view, hold the records of the window they state.
 */
import { CONFORMANCE_DOMAINS, CONFORMANCE_RELATIONS, CONFORMANCE_TYPES } from "@haibun/core/lib/test/quad-store-conformance.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { describe, expect, it } from "vitest";
import { Access, AccessQuery, type Visibility } from "@haibun/core/lib/domains/resources.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { readerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { hasValue, manchesterOf } from "@haibun/core/lib/records/domains/class-expression.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "@haibun/core/lib/test/declared-types.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { TASK, TASK_DOMAINS, TASK_STATUS, taskNode } from "@haibun/core/lib/test/task-records.js";
import { VISIT, visitsHeldBy, WINDOW_DOMAINS } from "@haibun/core/lib/test/time-window-conformance.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { newStoreChain, QuadStore } from "@haibun/core/lib/quad-store.js";
import { readDeclarationsOf } from "@haibun/core/lib/records/derivations/read-records.js";
import type { TSampleSelection } from "../domains/graph-view.js";
import { GraphSource } from "./graph-source.js";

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
/** A type a connected instance draws and this one doesn't declare. */
const ELSEWHERE = "Elsewhere";
const asked = (perTypeLimit: number) => ({ perTypeLimit, selection: { queries: { [TASK]: manchesterOf(hasValue(TASK_STATUS, "open")) } } });

describe("a clustered read with a query for a type", () => {
	it("samples the records the query selects, and its cluster counts every record of the type", async () => {
		const { clusters } = await new GraphSource(await held()).clustered(asked(10));
		const cluster = clusters.find(({ type }) => type === TASK);
		expect([...(cluster?.sampledSubjects ?? [])].sort()).toEqual(["a", "b"]);
		expect(cluster).toMatchObject({ totalCount: 3, omittedCount: 1 });
	});

	it("samples every record of a type it states no query for", async () => {
		const { clusters } = await new GraphSource(await held()).clustered({ perTypeLimit: 10 });
		expect([...(clusters.find(({ type }) => type === TASK)?.sampledSubjects ?? [])].sort()).toEqual(["a", "b", "c"]);
	});

	it("draws the instance's other types where a query names a type only a peer declares, for its own reader and for a peer", async () => {
		const queries = { [ELSEWHERE]: ELSEWHERE };
		for (const scope of ["federated", "own"] as const) {
			const { clusters } = await new GraphSource(await held()).clustered({ perTypeLimit: 10, scope, selection: { queries } });
			expect(clusters, scope).toContainEqual(expect.objectContaining({ type: TASK, sampledCount: 3 }));
		}
	});

	it("samples the setting's count of a selection wider than the setting, and states what the sample leaves out", async () => {
		// The selection isn't refused for being wider than the setting: the view draws the setting's count of it, and its cluster
		// counts the rest, which is how the "+N more" node reaches them.
		const { clusters } = await new GraphSource(await held()).clustered(asked(1));
		const cluster = clusters.find(({ type }) => type === TASK);
		expect(cluster?.sampledSubjects, "the sample holds one of the two records the query selects").toHaveLength(1);
		expect(cluster, "the type's records the sample leaves out are the ones it states").toMatchObject({ totalCount: 3, omittedCount: 2 });
	});

	it("takes that count as it does without a query: a record before its parts, each part it leaves out counted under it", async () => {
		const { issue: ISSUE } = CONFORMANCE_TYPES;
		const domains = Object.values(CONFORMANCE_DOMAINS);
		const store = storeOfDomains(domains, OPEN_TEST_LEVELS);
		const issue = (id: string, generatedAtTime: string, more: Record<string, unknown> = {}) =>
			store.merge({ "@type": ISSUE, id, status: "open", generatedAtTime, accessLevel: Access.unrestricted, ...more });
		await issue("whole", "2026-12-10T00:00:00.000Z");
		// The part is newer than its whole, so a read of the selection returns it first.
		await issue("part", "2026-12-11T00:00:00.000Z", { [CONFORMANCE_RELATIONS.partOf]: referenceTo(ISSUE, "whole") });
		const world = { ...getDefaultWorld(), domains: mapDefinitionsToDomains(domains, resolveOrigin) };
		world.shared.getStore = () => store;
		const { clusters } = await new GraphSource(world).clustered({ perTypeLimit: 1, selection: { queries: { [ISSUE]: manchesterOf(hasValue("status", "open")) } } });
		expect(clusters.find(({ type }) => type === ISSUE)).toMatchObject({ sampledSubjects: ["whole"], omittedUnder: { whole: 1 } });
	});

	it("samples the records stored at exactly the level the selection states, and at every level its caller reads where it states none", async () => {
		const world = await held();
		await world.shared.getStore().merge({ ...taskNode("p", "open"), accessLevel: Access.confidential });
		const sampled = async (selection: TSampleSelection) => {
			const { clusters } = await runInCall(readerAt(Access.confidential), () => new GraphSource(world).clustered({ perTypeLimit: 10, selection }));
			return [...(clusters.find(({ type }) => type === TASK)?.sampledSubjects ?? [])].sort();
		};
		expect(await sampled({})).toEqual(["a", "b", "c", "p"]);
		expect(await sampled({ accessLevel: AccessQuery.all })).toEqual(["a", "b", "c", "p"]);
		expect(await sampled({ accessLevel: AccessQuery.confidential }), "confidential alone").toEqual(["p"]);
		expect(await sampled({ accessLevel: AccessQuery.unrestricted, ...asked(10).selection }), "with the records a query selects").toEqual(["a", "b"]);
	});

	it("selects at the level of its call, so a reader at unrestricted samples no record held confidential", async () => {
		const world = await held();
		await world.shared.getStore().merge({ ...taskNode("p", "open"), accessLevel: Access.confidential });
		const sampled = async (level: Visibility) => {
			const { clusters } = await runInCall(readerAt(level), () => new GraphSource(world).clustered(asked(10)));
			return [...(clusters.find(({ type }) => type === TASK)?.sampledSubjects ?? [])].sort();
		};
		expect(await sampled(Access.confidential)).toEqual(["a", "b", "p"]);
		expect(await sampled(Access.unrestricted)).toEqual(["a", "b"]);
	});
});

describe("a clustered read and a view's axioms with a window", () => {
	const window = { by: WINDOW_BY.written, basis: TIME_BASIS.generated, to: "2026-01-20T00:00:00.000Z" } as const;
	const visited = async () => {
		const store = await visitsHeldBy(new QuadStore(newStoreChain(), OPEN_TEST_LEVELS, () => readDeclarationsOf(WINDOW_DOMAINS)));
		const world = { ...getDefaultWorld(), domains: WINDOW_DOMAINS };
		world.shared.getStore = () => store;
		return world;
	};

	it("samples the records of the window, and its cluster counts those alone", async () => {
		const { clusters } = await new GraphSource(await visited()).clustered({ perTypeLimit: 10, selection: { window } });
		expect(clusters.find(({ type }) => type === VISIT)).toMatchObject({ sampledSubjects: ["spring"], totalCount: 1, omittedCount: 0 });
	});

	it("states the axioms of the records in the window", async () => {
		const view = { perTypeLimit: 10, accessLevel: AccessQuery.all, overrides: {}, hiddenPredicates: [], prune: false };
		const individuals = async (more: { window?: typeof window }) => (await new GraphSource(await visited()).axiomsOf({ ...view, ...more })).summary.individuals;
		expect(await individuals({})).toBe(3);
		expect(await individuals({ window })).toBe(1);
	});
});
