import { describe, expect, it, vi } from "vitest";
import { derivedOnce } from "./derived-once.js";

describe("a derivation held for its input", () => {
	it("derives once for the same inputs, and again where one of them is another object", () => {
		const derive = vi.fn((of: readonly number[], add: number) => of.map((n) => n + add));
		const held = derivedOnce(derive);
		const input = [1, 2];
		expect(held(input, 1)).toBe(held(input, 1));
		expect(derive).toHaveBeenCalledTimes(1);
		expect(held([1, 2], 1), "an equal input that is another object").toEqual([2, 3]);
		expect(held(input, 2)).toEqual([3, 4]);
		expect(derive).toHaveBeenCalledTimes(3);
	});
});
