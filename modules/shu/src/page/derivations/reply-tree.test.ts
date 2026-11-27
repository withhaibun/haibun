import { describe, expect, it } from "vitest";
import { replyTree, type TReplyBranch } from "./reply-tree.js";

type TItem = { id: string; parent?: string };
const tree = (items: TItem[]) =>
	replyTree(
		items,
		(item) => item.id,
		(item) => item.parent,
	);
const shape = (branches: TReplyBranch<TItem>[]): unknown[] => branches.map(({ item, replies }) => (replies.length ? { [item.id]: shape(replies) } : item.id));

describe("a reply tree", () => {
	it("places each reply under its parent, recursively, in the order of the page", () => {
		expect(shape(tree([{ id: "a" }, { id: "b", parent: "a" }, { id: "c", parent: "b" }, { id: "d", parent: "a" }, { id: "e" }]))).toEqual([{ a: [{ b: ["c"] }, "d"] }, "e"]);
	});

	it("roots an item whose parent is off the page, and an item that replies to itself", () => {
		expect(
			shape(
				tree([
					{ id: "a", parent: "gone" },
					{ id: "b", parent: "b" },
				]),
			),
		).toEqual(["a", "b"]);
	});

	it("places each item of a cycle once, rooted at its first item on the page", () => {
		expect(
			shape(
				tree([
					{ id: "a", parent: "b" },
					{ id: "b", parent: "a" },
				]),
			),
		).toEqual([{ a: ["b"] }]);
	});
});
