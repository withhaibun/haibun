/**
 * The occurrences of a repeating event: each frequency repeats on the days its lists name, or on the start's own, until its count, its
 * last date or the horizon, less the dates it skips; and a rule that matches no day ends.
 */
import { describe, expect, it } from "vitest";
import { SCHEMA_DAYS_OF_WEEK } from "../../domains/vocabularies.js";
import { ScheduleFieldsSchema, type TScheduleFields } from "../../domains/schedule.js";
import { occurrencesOf } from "./schedule-occurrences.js";

const [MONDAY, , WEDNESDAY, , FRIDAY] = SCHEMA_DAYS_OF_WEEK;
const MOST = 100;
const at = (date: string) => Date.parse(date);
/** The days an event that starts at `start` occurs again on before `before`. */
const days = (start: string, schedule: TScheduleFields, before = "2027-03-01", most = MOST) =>
	occurrencesOf(start, ScheduleFieldsSchema.parse(schedule), at(before), most).map((ms) => new Date(ms).toISOString().slice(0, 10));
const START = "2026-12-16T09:00:00.000Z"; // a Wednesday

describe("the occurrences of a repeating event", () => {
	it("repeats weekly on the start's weekday at its time, and on each day the schedule names", () => {
		expect(occurrencesOf(START, { repeatFrequency: "P1W" }, at("2027-01-01"), MOST)).toEqual([at("2026-12-23T09:00:00Z"), at("2026-12-30T09:00:00Z")]);
		expect(days(START, { repeatFrequency: "P2W", byDay: [MONDAY, WEDNESDAY, FRIDAY] }, "2027-01-05"), "every other week, counted from Monday").toEqual([
			"2026-12-18",
			"2026-12-28",
			"2026-12-30",
			"2027-01-01",
		]);
	});

	it("ends at its count, which holds the start and the skipped dates, or on its last date", () => {
		expect(days(START, { repeatFrequency: "P1D", repeatCount: 4, exceptDate: ["2026-12-18T09:00:00.000Z"] })).toEqual(["2026-12-17", "2026-12-19"]);
		expect(days(START, { repeatFrequency: "P1D", endDate: "2026-12-18" }), "the last date is one it repeats on").toEqual(["2026-12-17", "2026-12-18"]);
		expect(days("2026-12-16", { repeatFrequency: "P1D", repeatCount: 3, exceptDate: ["2026-12-17"] }), "a whole day skips a whole day").toEqual(["2026-12-18"]);
	});

	it("repeats monthly on the start's day, on the days counted from either end, and not in a month without the day", () => {
		expect(days("2026-10-31", { repeatFrequency: "P1M" })).toEqual(["2026-12-31", "2027-01-31"]);
		expect(days("2026-11-30", { repeatFrequency: "P1M", byMonthDay: [-1] })).toEqual(["2026-12-31", "2027-01-31", "2027-02-28"]);
	});

	it("repeats yearly in the months it names, and every few hours through a day", () => {
		expect(days("2025-12-16", { repeatFrequency: "P1Y", byMonth: [2, 12] })).toEqual(["2026-02-16", "2026-12-16", "2027-02-16"]);
		expect(occurrencesOf(START, { repeatFrequency: "PT6H" }, at("2026-12-17T04:00:00Z"), MOST)).toEqual([
			at("2026-12-16T15:00:00Z"),
			at("2026-12-16T21:00:00Z"),
			at("2026-12-17T03:00:00Z"),
		]);
	});

	it("keeps a floating time's clock time", () => {
		expect(occurrencesOf("2026-12-16T09:00:00", { repeatFrequency: "P1D", repeatCount: 2 }, at("2027-01-01"), MOST)).toEqual([at("2026-12-17T09:00:00")]);
	});

	it("ends where a rule matches no day, and reads at most the repeats it is asked for", () => {
		expect(days(START, { repeatFrequency: "P1D", byMonth: [2], byMonthDay: [31] }, "2036-01-01")).toEqual([]);
		expect(occurrencesOf(START, { repeatFrequency: "PT1S" }, at("2036-01-01"), 5)).toHaveLength(5);
	});

	it("reads past the times it skips, so the repeats it returns are fewer than it is asked for only where the rule has no more", () => {
		const exceptDate = ["2026-12-17", "2026-12-18", "2026-12-19T00:00:00.000Z"];
		const hourly = { repeatFrequency: "PT1H", exceptDate };
		const times = occurrencesOf(START, hourly, at("2027-03-01"), 20);
		expect(times).toHaveLength(20);
		expect(times.slice(13, 16), "after the first day's last hour, the two days and the hour it skips").toEqual([
			at("2026-12-16T23:00:00Z"),
			at("2026-12-19T01:00:00Z"),
			at("2026-12-19T02:00:00Z"),
		]);
		expect(occurrencesOf(START, { ...hourly, repeatCount: 64 }, at("2027-03-01"), MOST), "a count holds the 49 times it skips").toHaveLength(14);
	});

	it("states a frequency as one whole number of one unit", () => {
		for (const repeatFrequency of ["P1M2D", "P0D", "PT", "P1.5W"]) expect(ScheduleFieldsSchema.safeParse({ repeatFrequency }).success, repeatFrequency).toBe(false);
	});
});
