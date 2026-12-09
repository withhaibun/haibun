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
