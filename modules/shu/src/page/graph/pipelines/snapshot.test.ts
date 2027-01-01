import { describe, expect, it } from "vitest";
import { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { subjectKey, type TQuad } from "@haibun/core/lib/quad-types.js";
import { servedTypes } from "@haibun/core/lib/test/declared-types.js";
import { listHeld, stepsShown } from "../../../test/setup.js";
import { PageWindowSchema } from "../../domains/page-window.js";
import { DeviceGraph } from "../../client-cache/pipelines/device-graph.js";
import { MemoryQuads } from "../../client-cache/pipelines/memory-quads.js";
import { SnapshotStore } from "../machines/snapshot-store.js";
import { CLUSTERED_READ } from "../domains/snapshot.js";
import { mergeAt } from "../derivations/snapshot-merge.js";
import { readSnapshot, type TSnapshotScope } from "./snapshot.js";

/** A sample the site drew of one Artifact: its generated time, without the kind and the level its type requires of a whole record. */
const DRAWN: TQuad[] = [
	{ subject: "a-1", predicate: "generatedAtTime", object: "2026-12-15T00:00:00.000Z", namedGraph: "Artifact", accessLevel: Access.confidential, timestamp: 1 },
];

/** The site's steps: the clustered read the graph calls. */
const SITE_STEPS = stepsShown([{ method: `GraphSource-${CLUSTERED_READ}`, stepperName: "GraphSource", stepName: CLUSTERED_READ, pattern: CLUSTERED_READ }]);

/** What the site serves for the clustered read: the drawn sample, no clusters, and no task states. */
const SERVED = { quads: DRAWN, clusters: [], taskStates: { tasks: [] } };
/** The site's conduit: the clustered read returns `SERVED`. */
const SITE = { follow: (_link, _why, schema) => Promise.resolve(schema.parse(SERVED)) } as ReturnType<TSnapshotScope["conduit"]>;
/** A type the model reads no declaration of. */
const UNDECLARED = (): undefined => undefined;

/** A scope whose site serves `DRAWN` as its clustered sample, over a page that holds `device`. */
const scopeOver = (device: DeviceGraph): TSnapshotScope => ({
	steps: () => Promise.resolve(listHeld(SITE_STEPS)),
	conduit: () => SITE,
	carried: () => undefined,
	held: () => device,
	model: (perTypeLimit) => new QuadGraphModel(perTypeLimit, UNDECLARED, UNDECLARED, () => new Set()),
	accessLevel: Access.confidential,
	window: undefined,
	heldSelected: () => Promise.resolve({}),
});

/** The sample of the Artifact `id`. */
const sampleOf = (id: string) => ({ ...SERVED, quads: DRAWN.map((quad) => ({ ...quad, subject: id })) });
/** The key of the Artifact `subject`, by which a scope pins it. */
const artifactKey = (subject: string): string => subjectKey({ namedGraph: "Artifact", subject });
/** The subjects a scope's snapshot draws. */
const drawnIn = (store: SnapshotStore): string[] => store.current("graph").quads.map(({ subject }) => subject);
/** A window of the last hour, as the page's route states it. */
const WINDOW = PageWindowSchema.parse({ span: "1h" });
const ASK = { scope: "graph", perTypeLimit: 10, types: undefined, queries: {}, pageWindow: undefined, drawn: () => Promise.resolve(), signal: new AbortController().signal };

describe("a graph snapshot read again", () => {
	/** A scope whose site returns each read's sample when the test releases it, in the order the reads started. */
	const held = () => {
		const replies: ((served: unknown) => void)[] = [];
		const site = { follow: (_link, _why, schema) => new Promise((resolve) => replies.push((served) => resolve(schema.parse(served)))) } as ReturnType<TSnapshotScope["conduit"]>;
		const scope = { ...scopeOver(new DeviceGraph(new MemoryQuads("snapshot-again", 1000), () => servedTypes({ Artifact: {} }))), conduit: () => site };
		return { scope, replies, started: (count: number) => expect.poll(() => replies.length).toBe(count) };
	};
	const everyLevel = mergeAt(AccessQuery.all);
	const unstarted = () => {
		throw new Error("the scope holds a snapshot, so streamed data doesn't start one");
	};

	it("holds its snapshot until the reply arrives, and keeps the records written and the subjects pinned meanwhile", async () => {
		const store = new SnapshotStore();
		const { scope, replies, started } = held();
		const first = readSnapshot(scope, store, ASK);
		await started(1);
		replies[0]?.(sampleOf("a-1"));
		await first;
		const again = readSnapshot(scope, store, { ...ASK, perTypeLimit: 1 });
		await started(2);
		expect(drawnIn(store)).toEqual(["a-1"]);
		store.pin("graph", [artifactKey("a-9")], unstarted);
		store.pin("", [], () => scope.model(1));
		store.merge(sampleOf("a-9").quads, everyLevel, unstarted);
		replies[1]?.(sampleOf("a-2"));
		await again;
		expect(drawnIn(store), "a pinned subject is drawn past the limit").toEqual(["a-2", "a-9"]);
	});

	it("keeps a record a reader revealed that the next read's sample leaves out, until a write moves it past the level the page reads at", async () => {
		const store = new SnapshotStore();
		const { scope, replies, started } = held();
		const atPublic = { ...scope, accessLevel: Access.unrestricted };
		const rule = mergeAt(Access.unrestricted);
		const revealed = sampleOf("revealed").quads.map((quad) => ({ ...quad, accessLevel: Access.unrestricted }));
		const readAgain = async (): Promise<string[]> => {
			const before = replies.length;
			const read = readSnapshot(atPublic, store, ASK);
			await started(before + 1);
			replies[before]?.(sampleOf("sampled"));
			await read;
			return drawnIn(store);
		};
		store.pin("", [], () => scope.model(1));
		await readAgain();
		store.pin("graph", [artifactKey("revealed")], unstarted);
		store.merge(revealed, rule, unstarted);
		expect(await readAgain(), "drawn past a read that doesn't sample it").toEqual(["sampled", "revealed"]);
		expect([...store.merge(sampleOf("revealed").quads, rule, unstarted)], "moved to confidential").toContain(ASK.scope);
		expect(await readAgain()).toEqual(["sampled"]);
	});

	it("leaves out a record revealed before a reader stated a query its type doesn't select it by, and keeps one revealed since", async () => {
		const store = new SnapshotStore();
		const { scope, replies, started } = held();
		const reveal = (id: string): void => {
			store.pin("graph", [artifactKey(id)], unstarted);
			store.merge(sampleOf(id).quads, everyLevel, unstarted);
		};
		const readWith = async (queries: Record<string, string>, meanwhile: () => void = () => undefined): Promise<string[]> => {
			const before = replies.length;
			const read = readSnapshot(scope, store, { ...ASK, queries });
			await started(before + 1);
			meanwhile();
			replies[before]?.(sampleOf("selected"));
			await read;
			return drawnIn(store);
		};
		store.pin("", [], () => scope.model(1));
		await readWith({});
		reveal("before");
		expect(await readWith({}), "without a query").toEqual(["selected", "before"]);
		const query = { Artifact: "name value open" };
		expect(await readWith(query, () => reveal("since")), "with the query the reader stated").toEqual(["selected", "since"]);
		expect(await readWith(query), "read again with the same query").toEqual(["selected", "since"]);
		expect(await readWith({}), "without it again").toEqual(["selected", "since"]);
		expect([store.release("graph"), store.release("graph")], "what the scope draws is stated anew, as by a scene").toEqual([true, false]);
		expect(await readWith({})).toEqual(["selected"]);
	});

	it.each([
		["that narrows its type", { queries: { Artifact: 'kind value "log"' } }],
		["in a window of time", { pageWindow: WINDOW }],
	])("takes no record written during a read %s, and names the scope to read again", async (_, narrowing) => {
		const store = new SnapshotStore();
		const { scope, replies, started } = held();
		store.pin("", [], () => scope.model(1));
		const narrowed = readSnapshot(scope, store, { ...ASK, ...narrowing });
		await started(1);
		expect([...store.merge(sampleOf("a-9").quads, everyLevel, unstarted)]).toEqual([ASK.scope]);
		replies[0]?.(sampleOf("a-1"));
		await narrowed;
		expect(drawnIn(store)).toEqual(["a-1"]);
	});

	it("leaves out a record revealed in one window of time once it is read in another", async () => {
		const store = new SnapshotStore();
		const { scope, replies, started } = held();
		store.pin("graph", [artifactKey("revealed")], () => scope.model(10));
		store.merge(sampleOf("revealed").quads, everyLevel, () => scope.model(1));
		const windowed = readSnapshot(scope, store, { ...ASK, pageWindow: WINDOW });
		await started(1);
		replies[0]?.(sampleOf("in the window"));
		await windowed;
		expect(drawnIn(store)).toEqual(["in the window"]);
	});

	it("holds the newest read's snapshot, whichever reply arrives first, and each read returns it", async () => {
		const store = new SnapshotStore();
		const { scope, replies, started } = held();
		const reads = [readSnapshot(scope, store, ASK), readSnapshot(scope, store, { ...ASK, perTypeLimit: 20 })];
		await started(2);
		replies[1]?.(sampleOf("newer"));
		replies[0]?.(sampleOf("older"));
		expect((await Promise.all(reads)).map(({ quads }) => quads.map(({ subject }) => subject))).toEqual([["newer"], ["newer"]]);
		expect(drawnIn(store)).toEqual(["newer"]);
	});
});

describe("a graph snapshot read in parts", () => {
	/** How many Artifacts the site holds. */
	const HELD = 5_000;
	const artifact = (n: number) => `a-${n}`;
	const drawnOf = (ids: readonly string[]) => ids.flatMap((id) => sampleOf(id).quads);
	/** A scope whose site samples `HELD` Artifacts by the limit and the offset of each read, with the reads made. */
	const inParts = () => {
		const asked: { perTypeLimit: number; offset?: number; types?: string[]; selection?: unknown }[] = [];
		const site = {
			follow: (link, _why, schema) => {
				const params = link.params as (typeof asked)[number];
				asked.push(params);
				const { perTypeLimit, offset = 0 } = params;
				const ids = Array.from({ length: Math.max(0, Math.min(perTypeLimit, HELD - offset)) }, (_, at) => artifact(offset + at));
				const cluster = {
					type: "Artifact",
					totalCount: HELD,
					sampledCount: ids.length,
					omittedCount: HELD - ids.length,
					sampledSubjects: ids,
					omittedUnder: { [artifact(0)]: HELD - offset - ids.length },
				};
				return Promise.resolve(schema.parse({ quads: drawnOf(ids), clusters: [{ ...cluster, displayLabels: {} }], taskStates: { tasks: [] } }));
			},
		} as ReturnType<TSnapshotScope["conduit"]>;
		return { scope: { ...scopeOver(new DeviceGraph(new MemoryQuads("snapshot-parts", 1000), () => servedTypes({ Artifact: {} }))), conduit: () => site }, asked };
	};
	const count = (store: SnapshotStore) => new Set(drawnIn(store)).size;

	it("draws each part before it reads more than the next, and holds what a read at once would", async () => {
		const [{ scope, asked }, store, drawn] = [inParts(), new SnapshotStore(), [] as number[]];
		const ask = { ...ASK, perTypeLimit: 4_500, drawn: async () => void drawn.push(count(store)) };
		const { quads, clusters } = await readSnapshot(scope, store, ask);
		expect(drawn, "the last part is drawn by the view, as every snapshot is").toEqual([100, 2_100, 4_100]);
		expect(asked.map(({ perTypeLimit, offset }) => [offset, perTypeLimit])).toEqual([
			[undefined, 100],
			[100, 2_000],
			[2_100, 2_000],
			[4_100, 400],
		]);
		expect(quads).toHaveLength(4_500);
		expect(clusters).toMatchObject([{ totalCount: HELD, sampledCount: 4_500, omittedCount: 500 }]);
	});

	it("reads each part at the level and in the window the read started with, and reads no part once a later read or the view's leaving ends it", async () => {
		const [{ scope, asked }, store] = [inParts(), new SnapshotStore()];
		const leaving = new AbortController();
		const left = { ...ASK, perTypeLimit: 5_000, signal: leaving.signal, drawn: () => Promise.resolve(leaving.abort()) };
		await readSnapshot(scope, store, left);
		expect(asked).toHaveLength(2);
		expect(new Set(asked.map(({ selection }) => JSON.stringify(selection))), "one selection for every part").toEqual(
			new Set([JSON.stringify({ accessLevel: Access.confidential })]),
		);
		let later: Promise<unknown> | undefined;
		const overtaken = readSnapshot(scope, store, { ...ASK, perTypeLimit: 5_000, drawn: async () => void (later ??= readSnapshot(scope, store, { ...ASK, perTypeLimit: 20 })) });
		await Promise.all([overtaken, expect.poll(() => later).toBeDefined()]);
		await later;
		expect([count(store), (await overtaken).quads.length], "the later read's records alone").toEqual([20, 20]);
	});

	it("states what is left out under a record by whichever read has read more records, while a scope is read again", async () => {
		const [{ scope, asked }, store, under] = [inParts(), new SnapshotStore(), new Map<number | undefined, number | undefined>()];
		await readSnapshot(scope, store, { ...ASK, perTypeLimit: 3_000 });
		const follow: ReturnType<TSnapshotScope["conduit"]>["follow"] = (...call) => {
			under.set(asked.length, store.current("graph").clusters[0]?.omittedUnder?.[artifact(0)]);
			return scope.conduit().follow(...call);
		};
		const first = asked.length;
		await readSnapshot({ ...scope, conduit: () => ({ ...scope.conduit(), follow }) }, store, { ...ASK, perTypeLimit: 4_500 });
		expect([...under].map(([at, left]) => [Number(at) - first, left])).toEqual([
			[0, HELD - 3_000],
			[1, HELD - 3_000],
			[2, HELD - 3_000],
			[3, HELD - 4_100],
		]);
	});

	it("reads every part for a view that stays, where the view whose later read overtook its own left the page before that read ended", async () => {
		const [{ scope }, store, leaving] = [inParts(), new SnapshotStore(), new AbortController()];
		const leaves = { ...ASK, perTypeLimit: 4_500, signal: leaving.signal, drawn: () => new Promise<void>(() => leaving.abort()) };
		let later: Promise<unknown> | undefined;
		const stays = readSnapshot(scope, store, { ...ASK, perTypeLimit: 3_000, drawn: async () => void (later ??= readSnapshot(scope, store, leaves)) });
		expect((await stays).quads).toHaveLength(3_000);
		await later;
		expect(count(store)).toBe(3_000);
	});

	it("extends what the scope holds while it is read again, and replaces it at the first part of a read that selects other records", async () => {
		const [{ scope }, store, drawn] = [inParts(), new SnapshotStore(), [] as number[]];
		const ask = { ...ASK, perTypeLimit: 3_000, drawn: async () => void drawn.push(count(store)) };
		await readSnapshot(scope, store, ask);
		await readSnapshot(scope, store, { ...ask, perTypeLimit: 4_000 });
		expect(drawn, "read further, the parts that bring nothing aren't drawn").toEqual([100, 2_100]);
		expect(count(store)).toBe(4_000);
		await readSnapshot(scope, store, { ...ask, queries: { Artifact: "name value open" } });
		expect(drawn.slice(2), "of another query").toEqual([100, 2_100]);
	});
});

describe("a graph snapshot the site serves", () => {
	it("draws the site's sample and doesn't keep it on the device, which holds records only as a read stated them whole", async () => {
		const device = new DeviceGraph(new MemoryQuads("snapshot-test", 1000), () => servedTypes({ Artifact: {} }));
		const snapshot = await readSnapshot(scopeOver(device), new SnapshotStore(), ASK);
		expect(snapshot.quads.map(({ subject }) => subject)).toEqual(["a-1"]);
		expect(await device.all()).toEqual([]);
	});
});
