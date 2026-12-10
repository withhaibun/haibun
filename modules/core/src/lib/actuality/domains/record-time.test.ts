import { describe, it, expect } from "vitest";
import { effortText, timeAfter, totalEffortMs } from "./record-time.js";

const START = Date.parse("2026-01-31T00:00:00.000Z");

describe("timeAfter", () => {
	it("adds an ISO 8601 duration's weeks, days and times to a start", () => {
		expect(timeAfter(START, "P2D")).toBe(Date.parse("2026-02-02T00:00:00.000Z"));
		expect(timeAfter(START, "P1W")).toBe(Date.parse("2026-02-07T00:00:00.000Z"));
		expect(timeAfter(START, "PT1H30M")).toBe(Date.parse("2026-01-31T01:30:00.000Z"));
		expect(timeAfter(START, "P1DT0.5S")).toBe(Date.parse("2026-02-01T00:00:00.500Z"));
	});
	it("adds years and months on the UTC calendar", () => {
		expect(timeAfter(START, "P1Y1M")).toBe(Date.parse("2027-03-03T00:00:00.000Z"));
	});
	it("returns undefined for text that isn't an ISO 8601 duration", () => {
		for (const text of ["", "P", "PT", "P1DT", "172800000", "2D", "P1H"]) expect(timeAfter(START, text)).toBeUndefined();
	});
});

describe("effort", () => {
	it("totals the durations a plan states, apart from a text that isn't one", () => {
		expect(totalEffortMs(["PT2H", "P1DT30M", "soon"])).toBe((2 * 60 + 24 * 60 + 30) * 60_000);
	});
	it("reads as days, hours and minutes", () => {
		expect(effortText(totalEffortMs(["P2DT4H", "PT15M"]))).toBe("2 d 4 h 15 min");
		expect(effortText(0)).toBe("0 h");
	});
});
