/**
 * The schedule a repeating event repeats by, as schema.org states it (https://schema.org/Schedule): how often, on which days and months,
 * until when or how many times, and the dates it skips. An RRULE of an iCalendar file (RFC 5545) states the same parts, so a frequency
 * is one whole number of one unit, as its FREQ and INTERVAL are.
 */
import * as z from "zod";
import { SCHEMA_DAYS_OF_WEEK } from "./vocabularies.js";

/** A calendar's time: a date for a day as a whole, a date and time in UTC, or a date and time without a zone, which is the same
 *  clock time wherever it is read (RFC 5545 §3.3.5, a floating time). */
export const CalendarTimeSchema = z.union([z.iso.date(), z.iso.datetime({ local: true })]);

/** The unit of a schedule's frequency: `T` before the letter of a unit of time, as an ISO 8601 duration states it. */
export const REPEAT_UNIT = { second: "TS", minute: "TM", hour: "TH", day: "D", week: "W", month: "M", year: "Y" } as const;
export type TRepeatUnit = (typeof REPEAT_UNIT)[keyof typeof REPEAT_UNIT];
/** A schedule's frequency: an ISO 8601 duration of one whole number of one unit, such as `P2W` or `PT4H`. */
const REPEAT_FREQUENCY = /^P(?:([1-9]\d*)([DWMY])|T([1-9]\d*)([HMS]))$/;
const RepeatFrequencySchema = z.string().regex(REPEAT_FREQUENCY, "a repeatFrequency is one whole number of one unit, such as P2W or PT4H");

/** Returns the unit of a `repeatFrequency` and how many of it stand between two repeats. */
export function repeatOf(repeatFrequency: string): { every: number; unit: TRepeatUnit } {
	const [, days, dayUnit, times, timeUnit] = REPEAT_FREQUENCY.exec(RepeatFrequencySchema.parse(repeatFrequency)) ?? [];
	return { every: Number(days ?? times), unit: (dayUnit ?? `T${timeUnit}`) as TRepeatUnit };
}

/** Returns the `repeatFrequency` of a schedule that repeats after every `every` of `unit`. */
export const repeatFrequencyOf = (every: number, unit: TRepeatUnit): string =>
	RepeatFrequencySchema.parse(unit.startsWith("T") ? `PT${every}${unit.slice(1)}` : `P${every}${unit}`);

/** What a Schedule states. */
export const ScheduleFieldsSchema = z.object({
	repeatFrequency: RepeatFrequencySchema,
	repeatCount: z.number().int().positive().optional(),
	/** The last date it repeats on (RFC 5545's UNTIL). */
	endDate: CalendarTimeSchema.optional(),
	byDay: z.array(z.enum(SCHEMA_DAYS_OF_WEEK)).optional(),
	byMonth: z.array(z.number().int().min(1).max(12)).optional(),
	byMonthDay: z
		.array(
			z
				.number()
				.int()
				.min(-31)
				.max(31)
				.refine((day) => day !== 0, "a day of the month isn't 0"),
		)
		.optional(),
	exceptDate: z.array(CalendarTimeSchema).optional(),
});
export type TScheduleFields = z.infer<typeof ScheduleFieldsSchema>;
