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

const YEAR_MS = 365 * DAY_MS;
/** The units a span is stated in, each with its milliseconds and the span from which the next one states it: a unit is kept while it counts more than the next would. */
const SPAN_UNITS = [
	{ unit: "s", ms: 1000, below: MINUTE_MS },
	{ unit: "m", ms: MINUTE_MS, below: 3 * HOUR_MS },
	{ unit: "h", ms: HOUR_MS, below: 3 * DAY_MS },
	{ unit: "d", ms: DAY_MS, below: 3 * YEAR_MS },
	{ unit: "y", ms: YEAR_MS, below: Number.POSITIVE_INFINITY },
] as const;
type TSpan = { n: number; unit: (typeof SPAN_UNITS)[number]["unit"] };
/** Returns a span of `ms` milliseconds as a count of one unit. A span of no length or less is 0 seconds. */
export function spanOf(ms: number): TSpan {
	const whole = Math.max(0, Math.round(ms / 1000) * 1000);
	const { unit, ms: each } = SPAN_UNITS.find(({ below }) => whole < below) ?? SPAN_UNITS[4];
	return { n: Math.round(whole / each), unit };
}
/** Returns a span of `ms` milliseconds in the fewest characters, such as `15s`, `24m`, `50h` or `24d`. */
export const spanSaid = (ms: number): string => {
	const { n, unit } = spanOf(ms);
	return `${n}${unit}`;
};

/** How far off an instant is stated as a span: one further off, either way, is stated as its date. */
const NEAR_MS = 30 * DAY_MS;
/** Returns the instant `at` as it stands to `now`, in the fewest words: `in 12h` or `2d ago` within 30 days, and otherwise its whole date in `zone`, such as `Dec 31, 2098`. */
export function instantAway(at: number, now: number, { locale, timeZone }: TReaderZone): string {
	const off = at - now;
	if (Math.abs(off) > NEAR_MS) return dateFormat(locale, { timeZone, year: "numeric", month: "short", day: "numeric" }).format(at);
	return off < 0 ? `${spanSaid(-off)} ago` : `in ${spanSaid(off)}`;
}

/** The locale whose dates read as ISO 8601 writes them, a year first. */
const ISO_LOCALE = "sv-SE";
/** Returns the instant `at` in `timeZone` as a native date and time control holds it, such as `2026-12-15T14:00:00`. */
export const localInstant = (at: number, timeZone: string): string =>
	dateFormat(ISO_LOCALE, { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(at).replace(" ", "T");

/** Returns a count in `locale`: grouped below a million, and in compact notation with one fraction digit from a million. */
export const formatCount = (count: number, locale: string): string =>
	new Intl.NumberFormat(locale, count < COMPACT_FROM ? { maximumFractionDigits: 0 } : { notation: "compact", maximumFractionDigits: 1 }).format(count);
