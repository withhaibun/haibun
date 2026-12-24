/**
 * The occurrences of a repeating event, as the Schedule it repeats by states them (RFC 5545 §3.3.10). Each day from the event's start to
 * the horizon is read once, so an expansion ends however few days a rule matches, and a rule that matches none, such as each 31 February,
 * returns none. The days are read on the clock the start is stated in, so a floating time keeps its clock time on each day.
 */
import { SCHEMA_DAYS_OF_WEEK } from "../../domains/vocabularies.js";
import { REPEAT_UNIT, repeatOf, type TRepeatUnit, type TScheduleFields } from "../../domains/schedule.js";
import { DAY_MS, HOUR_MS, recordTimeMs } from "../../actuality/domains/record-time.js";
import { itemAt } from "../../domains/item-at.js";

/** The length of each unit of time a schedule repeats by within a day. */
const TIME_UNIT_MS: Partial<Record<TRepeatUnit, number>> = { [REPEAT_UNIT.second]: 1000, [REPEAT_UNIT.minute]: HOUR_MS / 60, [REPEAT_UNIT.hour]: HOUR_MS };
/** The days from the epoch's first day, a Thursday, back to the Monday of its week. */
const EPOCH_WEEKDAY = 3;
const DAYS_IN_WEEK = SCHEMA_DAYS_OF_WEEK.length;

/** The week of a day counted since the epoch, and its weekday in that week, Monday first as ISO 8601 counts them. */
export function weekdayOf(day: number): { week: number; weekday: number } {
	const week = Math.floor((day + EPOCH_WEEKDAY) / DAYS_IN_WEEK);
	return { week, weekday: day + EPOCH_WEEKDAY - week * DAYS_IN_WEEK };
}

/** A day as a rule reads it: its count since the epoch, its week, weekday (Monday first), month, day of the month and that day counted from
 *  the month's end. */
function dayOf(day: number) {
	const date = new Date(day * DAY_MS);
	const [year, month, monthDay] = [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()];
	const fromEnd = monthDay - new Date(Date.UTC(year, month + 1, 0)).getUTCDate() - 1;
	return { day, ...weekdayOf(day), year, month, monthDay, fromEnd };
}
type TDay = ReturnType<typeof dayOf>;

/** Returns whether the rule repeats on a day, for a rule that repeats by days, weeks, months or years: the day's period is one the
 *  frequency counts from the start, and the day is one its lists name, or the start's own where they name none. */
function repeatsOn(day: TDay, start: TDay, { byDay, byMonth, byMonthDay }: TScheduleFields, unit: TRepeatUnit, every: number): boolean {
	const inPeriod: Partial<Record<TRepeatUnit, number>> = {
		[REPEAT_UNIT.day]: day.day - start.day,
		[REPEAT_UNIT.week]: day.week - start.week,
		[REPEAT_UNIT.month]: (day.year - start.year) * 12 + day.month - start.month,
		[REPEAT_UNIT.year]: day.year - start.year,
	};
	if ((inPeriod[unit] ?? 0) % every !== 0) return false;
	if (byDay !== undefined && !byDay.includes(itemAt(SCHEMA_DAYS_OF_WEEK, day.weekday))) return false;
	if (byMonth !== undefined && !byMonth.includes(day.month + 1)) return false;
	if (byMonthDay !== undefined && !byMonthDay.includes(day.monthDay) && !byMonthDay.includes(day.fromEnd)) return false;
	if (byDay !== undefined || byMonthDay !== undefined) return true;
	if (unit === REPEAT_UNIT.week) return day.weekday === start.weekday;
	if (unit === REPEAT_UNIT.month) return day.monthDay === start.monthDay;
	return unit !== REPEAT_UNIT.year || (day.monthDay === start.monthDay && (byMonth !== undefined || day.month === start.month));
}

/** The time a start and a schedule state, in ms on the clock it is stated in: a zone's letter is left out, so a floating time and a UTC time
 *  are both read as they are written. */
const clockOf = (stated: string): number => Date.parse(stated.includes("T") ? `${stated.replace(/Z$/, "")}Z` : stated);

// C-DECISION: the expansion is core's own and not ical.js's, which reads the RRULE. ical.js doesn't return where a rule matches no day, such as
// one each day of February's 31st, and an event a page draws can come from anyone's calendar file.
/** Returns the first `most` times, in ms, at which an event that starts at `startDate` occurs again before `before`, less the dates the
 *  schedule skips. The start isn't one of them. A day the schedule skips is counted without reading its times, so the read is as long as the
 *  days before `before`, the times it returns and the times it names one by one. */
export function occurrencesOf(startDate: string, schedule: TScheduleFields, before: number, most: number): number[] {
	const { every, unit } = repeatOf(schedule.repeatFrequency);
	const { repeatCount = Number.POSITIVE_INFINITY, endDate, exceptDate = [] } = schedule;
	const startClock = clockOf(startDate);
	const start = dayOf(Math.floor(startClock / DAY_MS));
	const ofDay = startClock - start.day * DAY_MS;
	// A date ends with its day, so an event repeats on its last date at the event's time.
	const last = endDate === undefined ? Number.POSITIVE_INFINITY : clockOf(endDate) + (endDate.includes("T") ? 0 : DAY_MS - 1);
	const skipped = new Set(exceptDate.filter((except) => except.includes("T")).map(clockOf));
	const skippedDays = new Set(exceptDate.filter((except) => !except.includes("T")).map(clockOf));
	// A start is read back in the zone it is stated in: a UTC time and a date as they are, and a floating time in the reader's zone.
	const timeAt = (clock: number): number => (/T.*[^Z]$/.test(startDate) ? recordTimeMs(new Date(clock).toISOString().slice(0, -1)) : clock);
	const timeStep = TIME_UNIT_MS[unit];
	const step = timeStep === undefined ? DAY_MS : timeStep * every;
	const times: number[] = [];
	// The start is the first of the count, and a skipped time counts, as RFC 5545 counts it.
	let counted = 1;
	for (let day = start.day; day * DAY_MS <= Math.min(last, before + DAY_MS); day++) {
		const from = day * DAY_MS;
		if (!repeatsOn(dayOf(day), start, schedule, timeStep === undefined ? unit : REPEAT_UNIT.day, timeStep === undefined ? every : 1)) continue;
		// The day's first time after the start: the event's own clock time, or the first step at or after midnight.
		const stepped = timeStep === undefined ? from + ofDay : startClock + Math.ceil(Math.max(from - startClock, 0) / step) * step;
		const first = stepped <= startClock ? startClock + step : stepped;
		if (skippedDays.has(from)) {
			counted += Math.max(Math.ceil((from + DAY_MS - first) / step), 0);
			continue;
		}
		for (let clock = first; clock < from + DAY_MS; clock += step) {
			if (clock > last || timeAt(clock) >= before || counted >= repeatCount || times.length >= most) return times;
			counted++;
			if (!skipped.has(clock)) times.push(timeAt(clock));
		}
	}
	return times;
}
