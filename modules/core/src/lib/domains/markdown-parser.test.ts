import { describe, expect, it } from "vitest";
import { textName } from "./discourse-writes.js";
import { documentText } from "./markdown-parser.js";

describe("the words of a markdown document", () => {
	it.each([
		["a list whose items link", "- The seat is by the window. ([seat.txt](#File:umQw6iXQiDTh))\n- The room is held.", "The seat is by the window. (seat.txt) The room is held."],
		["a heading and its text", "# What is booked\n\nThe **room** is held.", "What is booked The room is held."],
		["an image by its alternative text", "![a cat](/cat.png) sleeps", "a cat sleeps"],
		["a block of code", "Run it:\n\n```sh\nnpm test\n```", "Run it: npm test"],
		["a text without markup", "The room is held\nfor two nights.", "The room is held for two nights."],
	])("are those of %s", (_, markdown, words) => {
		expect(documentText(markdown)).toBe(words);
	});
});

describe("the name that a text gives its record", () => {
	it("is cut at its words, so it holds no part of a link's address", () => {
		expect(textName("The seat is by the window of the second carriage. ([seat.txt](#File:umQw6iXQiDTh) and more)")).toBe(
			"The seat is by the window of the second carriage. (seat.txt…",
		);
	});

	it("is the text as it is written where it has no words", () => {
		expect(textName("![](/cat.png)")).toBe("![](/cat.png)");
	});
});
