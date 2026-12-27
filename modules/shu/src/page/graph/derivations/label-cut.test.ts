import { describe, expect, it } from "vitest";
import { slowOver } from "@haibun/core/lib/test/linear-time.js";
import { cutToFit, LABEL_ELLIPSIS, leastLength } from "./label-cut.js";

/** The width of a text in a font whose characters are 1 wide and whose ellipsis is 2. */
const widthOf = (text: string): number => text.length + (text.endsWith(LABEL_ELLIPSIS) ? 1 : 0);
const cut = (text: string, fit: number): string => cutToFit(text, fit, widthOf);

describe("a label cut to its mark's width", () => {
	it("is whole where it fits", () => {
		expect(cut("ab cd ef ghij", 13)).toBe("ab cd ef ghij");
	});

	it("ends with an ellipsis, and holds as many characters as fit with it", () => {
		expect(cut("ab cd ef ghij", 12)).toBe(`ab cd ef g${LABEL_ELLIPSIS}`);
	});

	it("keeps its first words past a width too narrow for them", () => {
		for (const fit of [4, 0]) expect(cut("Write the plan row for labels", fit)).toBe(`Write the plan${LABEL_ELLIPSIS}`);
	});

	it("doesn't count a mark before the name as a word", () => {
		expect(cut("\u25B6 Write the plan row", 1)).toBe(`\u25B6 Write the plan${LABEL_ELLIPSIS}`);
	});

	it("is whole where it holds no more words than it keeps", () => {
		for (const name of ["abcdefghij", "Stage one", "one two three"]) expect(cut(name, 1)).toBe(name);
	});

	it("doesn't end within a character of two code units", () => {
		expect(cut("a b c \u{1F44D}\u{1F44D}", 9)).toBe(`a b c${LABEL_ELLIPSIS}`);
	});

	it("reads a long name in linear time, whatever marks it holds", () => {
		expect(slowOver(leastLength, ["=", "- ", "a", " "])).toEqual([]);
	});
});
