/** What an edge states beneath its predicate, as the picture draws it, and whether two graphs state the same on each edge. */
import { describe, expect, it } from "vitest";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { sameNotes, withNotes } from "./edge-notes.js";

describe("an edge's note", () => {
	it("is drawn a line for each thing it states, under the predicate, and a long line is cut", () => {
		expect(withNotes("parent", undefined)).toBe("parent");
		const [predicate, short, long] = withNotes("parent", [`allows ${readAction(Access.unrestricted)}`, `allows ${readAction(Access.confidential)}, `.repeat(10)]).split("\n");
		expect([predicate, short]).toEqual(["parent", `allows ${readAction(Access.unrestricted)}`]);
		expect(long?.length).toBeLessThanOrEqual(60);
	});

	it("is the same as another's where each edge states the same lines", () => {
		const notes = new Map([["a", ["one", "two"]]]);
		expect(sameNotes(notes, new Map([["a", ["one", "two"]]]))).toBe(true);
		expect(sameNotes(notes, new Map([["a", ["one"]]]))).toBe(false);
		expect(sameNotes(notes, new Map())).toBe(false);
	});
});
