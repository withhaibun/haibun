/** The time on actuality's clock, as a record states a time. */
import type { TWorld } from "./world.js";

/** Returns the time on `world`'s clock as an ISO 8601 text. A record's write states it as the record's time. */
export const recordTime = (world: Pick<TWorld, "clock">): string => new Date(world.clock.now()).toISOString();

/** An ISO 8601 duration (https://www.iso.org/iso-8601-date-and-time-format.html), such as `P2D`, `PT1H30M` or `P1W`: weeks, or years, months, days,
 *  hours, minutes and seconds. */
const ISO_DURATION = /^P(?!$)(?:(\d+(?:\.\d+)?)W|(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)D)?(?:T(?=\d)(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?)$/;

/** Returns the time (epoch ms) `duration` after `start`, years and months added on the UTC calendar, or undefined where `duration` isn't an ISO 8601
 *  duration. */
export const timeAfter = (start: number, duration: string): number | undefined => {
	const matched = ISO_DURATION.exec(duration);
	if (matched === null) return undefined;
	const [weeks, years, months, days, hours, minutes, seconds] = matched.slice(1).map((n) => Number(n ?? 0)) as [number, number, number, number, number, number, number];
	const date = new Date(start);
	date.setUTCFullYear(date.getUTCFullYear() + years, date.getUTCMonth() + months);
	return date.getTime() + (((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60_000 + seconds * 1000;
};

/** Returns the time `value` states as a record holds it, in ms since the epoch: its ISO 8601 text, or the number it holds where the
 *  record states one. A text that states no time returns NaN. */
export const recordTimeMs = (value: unknown): number => {
	const ms = Date.parse(String(value));
	return Number.isNaN(ms) ? Number(value) : ms;
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Returns the work, in ms, that the ISO 8601 durations `durations` state together, each a span from time zero. A text that isn't a duration adds nothing. */
export const totalEffortMs = (durations: Iterable<string>): number => [...durations].reduce((total, duration) => total + (timeAfter(0, duration) ?? 0), 0);

/** Returns the text of `ms` of work in 24-hour days, hours and minutes, such as `2 d 4 h`, and `0 h` where it is none. */
export const effortText = (ms: number): string => {
	const minutes = Math.round(ms / MINUTE_MS);
	const parts = [
		[Math.floor(minutes / (DAY_MS / MINUTE_MS)), "d"],
		[Math.floor((minutes % (DAY_MS / MINUTE_MS)) / (HOUR_MS / MINUTE_MS)), "h"],
		[minutes % (HOUR_MS / MINUTE_MS), "min"],
	] as const;
	const stated = parts.filter(([count]) => count > 0).map(([count, unit]) => `${count} ${unit}`);
	return stated.length === 0 ? "0 h" : stated.join(" ");
};
