import { describe, expect, it } from "vitest";
import { MAX_INDENT_DEPTH, spanningForest, threadRows, type TParentEdge } from "./spanning-forest.js";

/** A record of a case: its id, the records it threads under, and its time. */
type TItem = { id: string; under: string[]; at: string };
const REL = "inReplyTo";
const edge = (id: string, rel = REL): TParentEdge => ({ id, persistedAs: "Note", rel });
const item = (id: string, under: string[] = [], at = id): TItem => ({ id, under, at });
const forestOf = (items: TItem[]) => spanningForest(items, { idOf: (one) => one.id, parentsOf: (one) => one.under.map((id) => edge(id)), timeOf: (one) => one.at });
/** Returns the parent of each record of `items`, by id, and undefined for a root. */
const parents = (items: TItem[]) => Object.fromEntries([...forestOf(items)].map(([id, node]) => [id, node.spanningParent?.id]));
/** Returns the ids of the edges of each kind of the record `id`. */
const kinds = (items: TItem[], id: string) => {
	const node = forestOf(items).get(id);
	return { off: node?.offPageParents.map((one) => one.id), cross: node?.crossParents.map((one) => one.id), cycle: node?.cycleParents.map((one) => one.id) };
};
/** Returns the ids and depths of the rows of `items`, collapsing `collapsed`. */
const rowsOf = (items: TItem[], collapsed: string[] = [], maxIndent = MAX_INDENT_DEPTH) =>
	threadRows(forestOf(items), new Set(collapsed), maxIndent).map(({ id, depth }) => `${"·".repeat(depth)}${id}`);

describe("the threads of a page", () => {
	it("places each record under the record it threads under, and roots a record whose parent is off the page", () => {
		const items = [item("a"), item("b", ["a"]), item("c", ["b"]), item("d", ["a"]), item("e", ["gone"])];
		expect(parents(items)).toEqual({ a: undefined, b: "a", c: "b", d: "a", e: undefined });
		expect(kinds(items, "e").off).toEqual(["gone"]);
		expect(rowsOf(items)).toEqual(["a", "·b", "··c", "·d", "e"]);
	});

	it("keeps a record's link to itself beside its place, and roots it", () => {
		const items = [item("a", ["a"])];
		expect(parents(items)).toEqual({ a: undefined });
		expect(kinds(items, "a").cycle).toEqual(["a"]);
	});

	it("roots a cycle that doesn't lead out at its oldest record, and keeps each record's other link in the cycle", () => {
		const two = [item("b", ["a"], "2"), item("a", ["b"], "1")];
		expect(parents(two)).toEqual({ a: undefined, b: "a" });
		expect(kinds(two, "a").cycle).toEqual(["b"]);
		const three = [item("a", ["c"], "3"), item("b", ["a"], "1"), item("c", ["b"], "2")];
		// b is the oldest; c threads under b, and a under c.
		expect(parents(three)).toEqual({ a: "c", b: undefined, c: "b" });
		expect(rowsOf(three)).toEqual(["b", "·c", "··a"]);
	});

	it("places a cycle that leads out under the record it leads to, each of its records once, closer to where it leads out", () => {
		// a, b and d thread under each other in a cycle, and d leads out to x.
		const items = [item("x"), item("a", ["b"]), item("b", ["d"]), item("d", ["a", "x"])];
		expect(parents(items)).toEqual({ x: undefined, a: "b", b: "d", d: "x" });
		expect(kinds(items, "d").cycle).toEqual(["a"]);
		expect(rowsOf(items)).toEqual(["x", "·d", "··b", "···a"]);
	});

	it("places a record that threads under a cycle under the cycle's record, as a link to another thread where it isn't its parent", () => {
		const items = [item("a", ["b"], "1"), item("b", ["a"], "2"), item("c", ["b"])];
		expect(parents(items)).toEqual({ a: undefined, b: "a", c: "b" });
		const diamond = [item("r"), item("p", ["r"]), item("q", ["r"]), item("s", ["p", "q"])];
		expect(parents(diamond).s, "the first of its parents").toBe("p");
		expect(kinds(diamond, "s").cross, "the other").toEqual(["q"]);
	});

	it("keeps an off-page parent beside a parent on the page", () => {
		const items = [item("a"), item("b", ["gone", "a"])];
		expect(parents(items)).toEqual({ a: undefined, b: "a" });
		expect(kinds(items, "b")).toEqual({ off: ["gone"], cross: [], cycle: [] });
	});

	it("indents to the deepest indent, counts descendants, and hides the replies of a collapsed record", () => {
		const chain = Array.from({ length: 8 }, (_, n) => item(`n${n}`, n === 0 ? [] : [`n${n - 1}`]));
		const rows = threadRows(forestOf(chain), new Set(), 3);
		expect(rows.at(-1)).toMatchObject({ depth: 7, visualDepth: 3, overflowDepth: 4 });
		expect(rows[0]?.descendantCount).toBe(7);
		expect(rowsOf(chain, ["n2"])).toEqual(["n0", "·n1", "··n2"]);
		const siblings = threadRows(forestOf([item("a"), item("b", ["a"]), item("c", ["a"])]), new Set(), MAX_INDENT_DEPTH);
		expect(
			siblings.map(({ ancestorRails }) => ancestorRails),
			"a rail continues past each reply with a later sibling",
		).toEqual([[], [true], [false]]);
	});

	it("reads a thread of thousands of records without exhausting the stack", () => {
		const chain = Array.from({ length: 20_000 }, (_, n) => item(`n${n}`, n === 0 ? [`n${19_999}`] : [`n${n - 1}`]));
		expect(threadRows(forestOf(chain), new Set(), MAX_INDENT_DEPTH)).toHaveLength(20_000);
	});
});
