import { describe, expect, it } from "vitest";
import { backoffMs } from "./pacing.js";

describe("the wait after failed attempts", () => {
	it("is the first wait after one failure, doubles at each further failure, and stops at the longest", () => {
		const retry = { firstMs: 100, mostMs: 500 };
		expect([1, 2, 3, 4, 5].map((failures) => backoffMs(retry, failures))).toEqual([100, 200, 400, 500, 500]);
		expect(backoffMs(retry, 0), "a count before the first failure waits the first wait").toBe(100);
	});
});
