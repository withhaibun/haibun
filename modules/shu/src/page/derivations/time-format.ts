/**
 * Formats an instant and a count in the reader's locale and time zone, through `Intl.DateTimeFormat`,
 * `Intl.RelativeTimeFormat` and `Intl.NumberFormat`. An instant on the reader's day reads as that day and its time, an
 * instant in the reader's week reads as its weekday and time, an instant in the reader's year reads as its month, day and
 * time, and an earlier instant adds its year. A week starts on Monday.
 */
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@haibun/core/lib/actuality/domains/record-time.js";

/** The locale and the time zone of a page's formats. */
export type TReaderZone = { locale: string; timeZone: string };

/** The days of an ISO 8601 week, Monday first, as the `weekday: "short"` part of the `en-US` locale names them. */
export const ISO_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
/** The ISO weekday of each `weekday: "short"` part in the `en-US` locale, Monday first. */
const ISO_WEEKDAY: Record<string, number> = Object.fromEntries(ISO_WEEKDAYS.map((name, day) => [name, day]));
/** The count from which a count reads in compact notation, such as `1.2M`. */
const COMPACT_FROM = 1_000_000;
const DATE_RE = [/^\d{4}-\d{2}-\d{2}(T|\s)\d{2}:\d{2}/, /^\d{4}-\d{2}-\d{2}$/, /^[A-Z][a-z]{2},?\s+\d{1,2}\s+[A-Z][a-z]{2}\s+\d{4}/];

/** The date formats made so far, by locale and options: a format is costly to make, and each card's time reads several. */
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** Returns the date format of `locale` with `options`, made once. */
function dateFormat(locale: string | undefined, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
	const key = `${locale}\u0000${JSON.stringify(options)}`;
	const held = dateFormats.get(key);
	if (held !== undefined) return held;
	const made = new Intl.DateTimeFormat(locale, options);
	dateFormats.set(key, made);
	return made;
}

/** Returns the locale and time zone the page's environment resolves. */
export function readerZone(): TReaderZone {
	const { locale, timeZone } = dateFormat(undefined, {}).resolvedOptions();
	return { locale, timeZone };
}

/** Whether a text states an instant: an ISO date or date-time, or a mail header's date. */
export const isDateValue = (value: string): boolean => DATE_RE.some((re) => re.test(value));

/** The calendar day of `instant` in `timeZone`, as days since the epoch, and its ISO weekday. */
function calendarDay(instant: Date, timeZone: string): { day: number; weekday: number; year: number } {
	const parts = Object.fromEntries(
		dateFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric", weekday: "short" })
			.formatToParts(instant)
			.map(({ type, value }) => [type, value]),
	);
	const weekday = ISO_WEEKDAY[String(parts.weekday)];
	if (weekday === undefined) throw new Error(`the weekday "${String(parts.weekday)}" isn't a weekday of the en-US locale`);
	const year = Number(parts.year);
	return { day: Date.UTC(year, Number(parts.month) - 1, Number(parts.day)) / DAY_MS, weekday, year };
}

/** The message for a text that doesn't state an instant, which can't be formatted as one. */
export const notAnInstantRefusal = (value: string): string => `"${value}" doesn't state an instant, so it can't be formatted as one`;

/** Returns `value` formatted relative to `now` in `zone`. Throws where `value` doesn't state an instant. */
export function formatInstant(value: string, now: Date, { locale, timeZone }: TReaderZone): string {
	const instant = new Date(value);
	if (Number.isNaN(instant.getTime())) throw new Error(notAnInstantRefusal(value));
	const time = dateFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit" }).format(instant);
	const at = calendarDay(instant, timeZone);
	const today = calendarDay(now, timeZone);
	if (at.day === today.day) return `${new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(0, "day")}, ${time}`;
	if (at.day - at.weekday === today.day - today.weekday) return `${dateFormat(locale, { timeZone, weekday: "long" }).format(instant)} ${time}`;
	const date: Intl.DateTimeFormatOptions = at.year === today.year ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" };
	return `${dateFormat(locale, { timeZone, ...date }).format(instant)} ${time}`;
}

/** Returns `value` in the fewest words that place it, for a narrow control: its time on the reader's day, and its day otherwise, with the year of an earlier one. */
export function formatInstantShort(value: string, now: Date, { locale, timeZone }: TReaderZone): string {
	const instant = new Date(value);
	const [at, today] = [calendarDay(instant, timeZone), calendarDay(now, timeZone)];
	const day: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", ...(at.year === today.year ? {} : { year: "numeric" }) };
	return dateFormat(locale, { timeZone, ...(at.day === today.day ? { hour: "2-digit", minute: "2-digit" } : day) }).format(instant);
}

/** The units that say how far off an instant is, each with its milliseconds, the longest first. */
const FAR_UNITS = [
	["year", 365 * DAY_MS],
	["day", DAY_MS],
	["hour", HOUR_MS],
	["minute", MINUTE_MS],
] as const;
/** Returns how far `value` is from `now` in the longest unit it fills, such as `in 54 days` or `5 minutes ago`. Throws where `value` doesn't state an instant. */
export function formatFromNow(value: string, now: Date, locale: string): string {
	const off = new Date(value).getTime() - now.getTime();
	if (Number.isNaN(off)) throw new Error(notAnInstantRefusal(value));
	const [unit, ms] = FAR_UNITS.find(([, each]) => Math.abs(off) >= each) ?? FAR_UNITS[3];
	return new Intl.RelativeTimeFormat(locale).format(Math.round(off / ms), unit);
}

/** The locale whose dates read as ISO 8601 writes them, a year first. */
const ISO_LOCALE = "sv-SE";
/** Returns the instant `at` in `timeZone` as a native date and time control holds it, such as `2026-12-15T14:00:00`. */
export const localInstant = (at: number, timeZone: string): string =>
	dateFormat(ISO_LOCALE, { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(at).replace(" ", "T");

/** Returns a count in `locale`: grouped below a million, and in compact notation with one fraction digit from a million. */
export const formatCount = (count: number, locale: string): string =>
	new Intl.NumberFormat(locale, count < COMPACT_FROM ? { maximumFractionDigits: 0 } : { notation: "compact", maximumFractionDigits: 1 }).format(count);
