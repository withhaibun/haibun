/**
 * The window of time the page's route states: the records written, accessed or read in it are those the page's lists, searches, counts and graphs read. The
 * window ends at `at`, or now where the route states no `at`, so that it moves with the time, and spans `span` before that.
 */
import * as z from "zod";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";

/** The span of a window without a beginning. */
export const EVERY_TIME = "all";
/** The spans the page offers to choose from. */
export const SPANS = [EVERY_TIME, "5m", "1h", "4h", "24h", "7d"] as const;

const SECOND_MS = 1000;
/** The first instant a window begins at, since a record's times compare as text only from a year of four digits. */
export const FIRST_INSTANT = Date.parse("0001-01-01T00:00:00.000Z");
/** The units a span is stated in, each in milliseconds, the longest first. */
export const SPAN_UNIT = { d: 86_400 * SECOND_MS, h: 3600 * SECOND_MS, m: 60 * SECOND_MS, s: SECOND_MS } as const;
/** A span's text: the whole of time, or a count of a unit, such as `90m`. */
export const SPAN_TEXT = new RegExp(`^(?:${EVERY_TIME}|(?<count>[1-9]\\d{0,11})(?<unit>[${Object.keys(SPAN_UNIT).join("")}]))$`);

export const PageWindowSchema = z.object({
	at: z.iso.datetime({ offset: true }).nullable().default(null).describe("The instant the page's window of time ends at, now where it is absent"),
	span: z.string().regex(SPAN_TEXT).default(EVERY_TIME).describe("How long before its end the page's window of time begins"),
	by: z.enum(WINDOW_BY).default(WINDOW_BY.written).describe("What places a record in the page's window of time"),
	basis: z.enum(TIME_BASIS).default(TIME_BASIS.generated).describe("The time by which a record is written in the page's window of time"),
});
export type TPageWindow = z.infer<typeof PageWindowSchema>;

/** Returns the window of the page that holds the records written between `from` and `to`. One without an end ends at `now`, as the page's own does, and one without a beginning holds all before its end. */
export const windowBetween = ({ from, to, basis }: { from?: string | undefined; to?: string | undefined; basis: TPageWindow["basis"] }, now: Date): Partial<TPageWindow> => ({
	basis,
	...(to === undefined ? {} : { at: to }),
	...(from === undefined ? {} : { span: `${Math.max(1, Math.ceil(((to === undefined ? now.getTime() : Date.parse(to)) - Date.parse(from)) / SECOND_MS))}s` }),
});
