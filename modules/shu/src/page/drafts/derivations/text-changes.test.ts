import { describe, expect, it } from "vitest";
import { CHANGED_PARTS, textChanges, type TTextChange } from "./text-changes.js";

const changed = (text: string, changes: readonly TTextChange[]): string =>
	[...changes].reverse().reduce((held, { at, removed, inserted }) => `${held.slice(0, at)}${inserted}${held.slice(at + removed.length)}`, text);

describe("the changes between two versions of a text", () => {
	const { written, typed } = CHANGED_PARTS;

	it("cover the words that differ, and leave the rest of each line", () => {
		const before = "# Rye\nA grass grown for its grain.\nIt is hardy.\n";
		const after = "# Rye\nA cereal grass grown widely for its grain.\n\nIt is hardy.\n";
		expect(textChanges(before, after, written)).toEqual([
			{ at: 8, removed: "", inserted: "cereal " },
			{ at: 20, removed: "", inserted: "widely " },
			{ at: 34, removed: "", inserted: "\n" },
		]);
		expect(changed(before, textChanges(before, after, written))).toBe(after);
	});

	it("cover a word whole where a write replaced it, and its characters that differ where a person typed them", () => {
		expect(textChanges("one cat", "one cats", written)).toEqual([{ at: 4, removed: "cat", inserted: "cats" }]);
		expect(textChanges("one cat", "one cats", typed)).toEqual([{ at: 7, removed: "", inserted: "s" }]);
	});

	it("give the second version from the first, whichever holds the text", () => {
		const versions = ["", "one line", "one line\n", "two\nlines\n", "two\n\nother lines", "naïve café", "naïve cafés 🍞", "🍞🥖", "🥖 a\tb  c"];
		for (const parts of [written, typed]) for (const before of versions) for (const after of versions) expect(changed(before, textChanges(before, after, parts))).toBe(after);
	});

	it("replace a line from its first changed word to its last where a comparison of every changed line's words would pass the bound of one comparison", () => {
		const words = (word: string) => Array.from({ length: 600 }, (_, at) => (at % 2 === 0 ? "kept" : `${word}${at}`)).join(" ");
		const text = (word: string, lines: number) => Array.from({ length: lines }, (_, at) => `${words(word)}\nline ${at}\n`).join("");
		expect(textChanges(text("a", 1), text("b", 1), written).length, "the changed words of one line are compared").toBe(300);
		expect(textChanges(text("a", 20), text("b", 20), written).length, "each of twenty lines is one change").toBe(20);
	});

	it("keep a character of two code units whole", () => {
		// The two loaves share their first code unit, so a comparison by code unit would leave half of a character.
		expect(textChanges("a 🍞 b", "a 🥖 b", typed)).toEqual([{ at: 2, removed: "🍞", inserted: "🥖" }]);
	});
});
