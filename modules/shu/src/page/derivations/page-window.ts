/** Derives from the window of time the page's route states what a read of the page selects by it, and what the page states of it. */
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { validTimeOf } from "@haibun/core/lib/domains/hypermedia.js";
import { TIME_BASIS, WINDOW_BY, type TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import { EVERY_TIME, FIRST_INSTANT, PageWindowSchema, SPAN_TEXT, SPAN_UNIT, type TPageWindow } from "../domains/page-window.js";
import type { TRouteState } from "../domains/route.js";
import { formatInstant, formatInstantShort, type TReaderZone } from "./time-format.js";

const isoOf = (at: number): string => new Date(at).toISOString();

/** Returns the window `route` states, without the route's other parameters. */
export const statedWindow = (route: TRouteState): TPageWindow => PageWindowSchema.parse(route);

/** Whether the window leaves records out: it has a beginning or an end. A window of every time doesn't, whatever would place a record in it. */
export const narrows = ({ at, span }: Pick<TPageWindow, "at" | "span">): boolean => at !== null || span !== EVERY_TIME;

/** Returns the milliseconds `span` states, or undefined for every time. */
export function spanMs(span: string): number | undefined {
	const { count, unit } = SPAN_TEXT.exec(span)?.groups ?? {};
	return count === undefined ? undefined : Number(count) * SPAN_UNIT[unit as keyof typeof SPAN_UNIT];
}

/** Returns the span of `ms` milliseconds, in the longest unit that states it whole, and at least one second. */
export function spanOf(ms: number): string {
	const whole = Math.max(SPAN_UNIT.s, Math.ceil(ms / SPAN_UNIT.s) * SPAN_UNIT.s);
	const [unit, length] = Object.entries(SPAN_UNIT).find(([, length]) => whole % length === 0) ?? ["s", SPAN_UNIT.s];
	return `${whole / length}${unit}`;
}

/** Returns the window a read selects records by where the page states `stated` at the instant `now`, or undefined where it reads the records of every time. A
 *  window that ends now states no end, so a record written as it is read is in it. */
export function windowAt({ at, span, by, basis }: TPageWindow, now: number): TTimeWindow | undefined {
	if (!narrows({ at, span })) return undefined;
	const length = spanMs(span);
	const ends = {
		...(length === undefined ? {} : { from: isoOf(Math.max(FIRST_INSTANT, (at === null ? now : Date.parse(at)) - length)) }),
		...(at === null ? {} : { to: isoOf(Date.parse(at)) }),
	};
	return by === WINDOW_BY.written ? { by, basis, ...ends } : { by, ...ends };
}

/** Returns the window that begins at `from` and ends at `to`, each an instant, or null for an end the reader left open. A beginning without an end is
 *  fixed by ending the window at `now`, since a span alone moves with the time. */
export function windowBetween(from: number | null, to: number | null, now: number): Pick<TPageWindow, "at" | "span"> {
	if (from === null) return { at: to === null ? null : isoOf(to), span: EVERY_TIME };
	const end = to ?? now;
	return { at: isoOf(end), span: spanOf(end - from) };
}

/** Returns the window `stated` widened to hold the instant `time`. */
export function windowWith(stated: TPageWindow, time: number, now: number): Pick<TPageWindow, "at" | "span"> {
	const { from, to } = windowAt(stated, now) ?? {};
	const [begins, ends] = [from === undefined ? null : Math.min(Date.parse(from), time), Math.max(to === undefined ? now : Date.parse(to), time)];
	return windowBetween(begins, ends, now);
}

/** Returns the instant that places a record in a window by `basis`, whose type states its valid time in `validTimeField`, or undefined where it states none. */
export const placedAt = (record: Readonly<Record<string, unknown>>, validTimeField: string | undefined, basis: TPageWindow["basis"]): number | undefined => {
	const at = validTimeOf(record, basis === TIME_BASIS.valid ? validTimeField : LinkRelations.GENERATED_AT_TIME.rel);
	return at === undefined ? undefined : Date.parse(at);
};

/** What a record is in the window by, as the page states it. */
const PLACED_BY = {
	[WINDOW_BY.accessed]: "read or written",
	[WINDOW_BY.read]: "read",
	[WINDOW_BY.written]: { [TIME_BASIS.generated]: "generated", [TIME_BASIS.valid]: "whose valid time is" },
} as const;

/** Returns the statement of which records the window holds, such as `records generated from Dec 15 10:00 to Dec 15 14:00`. */
export function windowSaid(stated: TPageWindow, now: number, zone: TReaderZone): string {
	const held = windowAt(stated, now);
	return held === undefined ? "records of every time" : heldSaid(held, now, zone);
}

/** Returns the statement of which records a read's window `held` holds. */
export function heldSaid(held: TTimeWindow, now: number, zone: TReaderZone): string {
	const placed = held.by === WINDOW_BY.written ? PLACED_BY.written[held.basis] : PLACED_BY[held.by];
	const told = (at: string): string => formatInstant(at, new Date(now), zone);
	const { from, to } = held;
	if (from === undefined) return `records ${placed} by ${told(String(to))}`;
	return `records ${placed} from ${told(from)} to ${to === undefined ? "now" : told(to)}`;
}

/** Returns the window's short label for a narrow control: its span, after the day or the time it ends at where it doesn't end now. */
export function windowLabel({ at, span }: Pick<TPageWindow, "at" | "span">, now: number, zone: TReaderZone): string {
	if (at === null) return span;
	const ends = formatInstantShort(at, new Date(now), zone);
	return span === EVERY_TIME ? ends : `${ends} · ${span}`;
}
