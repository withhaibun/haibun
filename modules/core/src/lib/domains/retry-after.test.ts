import { describe, expect, it } from "vitest";
import { retryAfter } from "./retry-after.js";

const NOW = new Date("2026-11-24T00:00:00.000Z");

describe("the time a response's Retry-After states", () => {
	it("is a count of seconds after now, or the HTTP date it states, and undefined where the header is absent or states another value", () => {
		expect(retryAfter("120", NOW)).toEqual(new Date("2026-11-24T00:02:00.000Z"));
		expect(retryAfter("Tue, 24 Nov 2026 01:00:00 GMT", NOW)).toEqual(new Date("2026-11-24T01:00:00.000Z"));
		expect(retryAfter(null, NOW)).toBeUndefined();
		expect(retryAfter("soon", NOW)).toBeUndefined();
		expect(retryAfter("9".repeat(30), NOW), "a count that gives no date").toBeUndefined();
	});
});
