import { describe, expect, it } from "vitest";
import { indexAfterKey } from "./item-steps.js";

describe("the keys that move a reader through items", () => {
	it.each([
		["ArrowDown", 0, 1],
		["ArrowDown", 2, 2],
		["ArrowUp", 1, 0],
		["ArrowUp", 0, 0],
		["Home", 2, 0],
		["End", 0, 2],
	])("%s from %i moves to %i among three", (key, from, to) => expect(indexAfterKey(from, 3, key)).toBe(to));

	it("starts at the first item where the reader isn't on one, and leaves a key that doesn't move a reader", () => {
		expect(indexAfterKey(-1, 3, "ArrowUp")).toBe(0);
		expect(indexAfterKey(1, 3, "Enter")).toBeUndefined();
		expect(indexAfterKey(-1, 0, "ArrowDown")).toBeUndefined();
	});
});
