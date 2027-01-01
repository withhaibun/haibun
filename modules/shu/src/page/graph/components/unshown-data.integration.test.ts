/**
 * New data that changes nothing the graph shows, in a real browser: each node keeps the object it is drawn by, so the picture doesn't flicker. A page receives records of types its graph doesn't
 * show for as long as an instance runs.
 */
import { beforeAll, expect, test } from "vitest";
import { Access } from "@haibun/core/lib/domains/resources.js";
import type { TNodeNotes } from "../../../domains/graph-model.js";
import { modelIn, mountPolymorphicPage, quadsNamed, type TMountedPage, type TQuadFed } from "../../../test/polymorphic-page.js";

const IDS = ["n-a", "n-b", "n-c"];
const HIDDEN = "LogMessage";
const logged: TQuadFed = { subject: "l-1", namedGraph: HIDDEN, predicate: "name", object: "l-1", timestamp: 1, accessLevel: Access.confidential };
const noteOf = (drawn: string): TNodeNotes => new Map([["n-a", { lines: [{ drawn, whole: drawn }] }]]);

let mounted: TMountedPage;

/** Gives the graph `quads` and `notes`, as its host does when data arrives, and returns the nodes whose object was made again once the picture rests. */
async function rebuiltBy(quads: readonly TQuadFed[], notes: TNodeNotes): Promise<string[]> {
	type TNode = { __visual?: unknown };
	type TView = Element & { scene: { nodeMap: Map<string, TNode>; setModel(model: unknown): void } };
	const objects = (): void => {
		const { nodeMap } = (document.querySelector("shu-polymorphic-graph-view") as TView).scene;
		Object.assign(globalThis, { objects: new Map([...nodeMap].map(([id, { __visual }]) => [id, __visual])) });
	};
	await mounted.page.evaluate(objects);
	await mounted.page.evaluate(
		({ model, nodeNotes }) => {
			const maps = { knownClusters: new Map(), taskStates: new Map(), edgeNotes: new Map(), nodeNotes: new Map(nodeNotes) };
			(document.querySelector("shu-polymorphic-graph-view") as TView).scene.setModel({ ...model, ...maps });
		},
		{ model: { ...modelIn(quads), hiddenGraphs: [HIDDEN] }, nodeNotes: [...notes] },
	);
	await mounted.atRest();
	return await mounted.page.evaluate(() => {
		const { objects: before } = globalThis as unknown as { objects: Map<string, unknown> };
		const { nodeMap } = (document.querySelector("shu-polymorphic-graph-view") as TView).scene;
		return [...nodeMap].filter(([id, { __visual }]) => before.get(id) !== __visual).map(([id]) => id);
	});
}

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.feed(quadsNamed(IDS));
	await rebuiltBy(quadsNamed(IDS), noteOf("ends in 5m"));
	return () => mounted.close();
}, 150_000);

test("keeps each node's object as a record of a type the graph doesn't show arrives with a note of its own", { timeout: 60_000 }, async () => {
	const notes = new Map([["l-1", { title: "a log message", lines: [{ whole: "l-1" }] }], ...noteOf("ends in 5m")]);
	expect(await rebuiltBy([...quadsNamed(IDS), logged], notes)).toEqual([]);
});

test("makes again the object of the one node whose note is drawn another way", { timeout: 60_000 }, async () => {
	expect(await rebuiltBy(quadsNamed(IDS), noteOf("ends in 4m"))).toEqual(["n-a"]);
});
