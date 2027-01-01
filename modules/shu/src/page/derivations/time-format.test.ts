import { describe, expect, it } from "vitest";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@haibun/core/lib/actuality/domains/record-time.js";
import { formatCount, formatInstant, instantAway, isDateValue, notAnInstantRefusal, spanSaid } from "./time-format.js";

const TORONTO = { locale: "en-CA", timeZone: "America/Toronto" };
const MONTREAL = { locale: "fr-CA", timeZone: "America/Toronto" };
/** A Wednesday, at noon in Toronto. */
const NOW = new Date("2026-03-04T17:00:00Z");

describe("an instant", () => {
	it("reads as the reader's day and its time on the reader's day, in the reader's zone", () => {
		expect(formatInstant("2026-03-04T14:30:00Z", NOW, TORONTO)).toBe("today, 09:30 a.m.");
		expect(formatInstant("2026-03-05T03:30:00Z", NOW, TORONTO), "the next UTC day is the same day in Toronto").toMatch(/^today, /);
	});

	it("reads as its weekday in the reader's week, its month and day in the reader's year, and adds its year before it", () => {
		expect(formatInstant("2026-03-02T15:00:00Z", NOW, TORONTO)).toMatch(/^Monday /);
		expect(formatInstant("2026-03-01T15:00:00Z", NOW, TORONTO), "a week starts on Monday").toMatch(/^Mar\.? 1 /);
		expect(formatInstant("2025-12-25T15:00:00Z", NOW, TORONTO)).toMatch(/^Dec\.? 25, 2025 /);
	});

	it("formats in fr-CA in a named zone", () => {
		expect(formatInstant("2026-03-02T15:00:00Z", NOW, MONTREAL)).toBe("lundi 10 h 00");
		expect(formatInstant("2026-01-15T15:00:00Z", NOW, MONTREAL)).toBe("15 janv. 10 h 00");
		expect(formatInstant("2026-03-04T14:30:00Z", NOW, MONTREAL)).toBe("aujourd’hui, 09 h 30");
	});

	it("throws for a text that doesn't state an instant", () => {
		expect(() => formatInstant("not a date", NOW, TORONTO)).toThrow(notAnInstantRefusal("not a date"));
		expect(isDateValue("2026-03-04T14:30")).toBe(true);
		expect(isDateValue("Wed, 4 Mar 2026 14:30:00 +0000")).toBe(true);
		expect(isDateValue("12345")).toBe(false);
	});
});

describe("a span", () => {
	it("is a count of one unit, in the fewest characters", () => {
		expect([15 * 1000, 24 * MINUTE_MS, 50 * HOUR_MS, 24 * DAY_MS, 72 * 365 * DAY_MS].map(spanSaid)).toEqual(["15s", "24m", "50h", "24d", "72y"]);
	});

	it("keeps a unit while the next one would say less, and is rounded to the nearest count", () => {
		expect([60 * 1000, 90 * MINUTE_MS, 3 * HOUR_MS, 3 * DAY_MS, 7 * DAY_MS - 1000].map(spanSaid)).toEqual(["1m", "90m", "3h", "3d", "7d"]);
		expect([59_700, -5].map(spanSaid)).toEqual(["1m", "0s"]);
	});
});

describe("how far off an instant is", () => {
	const away = (off: number, zone = TORONTO) => instantAway(NOW.getTime() + off, NOW.getTime(), zone);

	it("is a span within 30 days either way", () => {
		expect([12 * HOUR_MS, 30 * DAY_MS, 0, -5 * HOUR_MS, -15 * 1000].map((off) => away(off))).toEqual(["in 12h", "in 30d", "in 0s", "5h ago", "15s ago"]);
	});

	it("is its whole date in the reader's zone beyond 30 days, the year with it", () => {
		expect(away(31 * DAY_MS)).toMatch(/^Apr\.? 4, 2026$/);
		expect(away(-31 * DAY_MS)).toMatch(/^Feb\.? 1, 2026$/);
		expect(away(31 * DAY_MS, MONTREAL)).toBe("4 avr. 2026");
	});
});

describe("a count", () => {
	it("is grouped below a million, and compact with one fraction digit from a million", () => {
		expect(formatCount(42, "en-US")).toBe("42");
		expect(formatCount(12_345, "en-US")).toBe("12,345");
		expect(formatCount(1_200_000, "en-US")).toBe("1.2M");
		expect(formatCount(15_000_000, "en-US")).toBe("15M");
		expect(formatCount(9_950_000, "en-US")).toBe("10M");
		expect(formatCount(9_940_000, "en-US")).toBe("9.9M");
		expect(formatCount(12_345, "fr-CA")).toBe("12\u00a0345");
	});
});
