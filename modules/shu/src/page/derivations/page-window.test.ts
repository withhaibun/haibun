/** What the page's window of time selects, and how the page states it, for each form a route states. */
import { describe, expect, it } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { EVERY_TIME, FIRST_INSTANT, PageWindowSchema, SPANS, type TPageWindow } from "../domains/page-window.js";
import { narrows, placedAt, spanMs, spanOf, windowAt, windowBetween, windowLabel, windowSaid, windowWith } from "./page-window.js";

const TORONTO = { locale: "en-CA", timeZone: "America/Toronto" };
/** Noon in Toronto. */
const NOW = Date.parse("2026-12-16T17:00:00.000Z");
/** Ten in the morning in Toronto, a day before. */
const ENDED = "2026-12-15T15:00:00.000Z";
const HOUR_MS = 3_600_000;
const window = (stated: Partial<TPageWindow>): TPageWindow => PageWindowSchema.parse(stated);

describe("the window a read selects records by", () => {
	it("is none for every time, whatever would place a record in it", () => {
		for (const stated of [{}, { by: WINDOW_BY.read }, { basis: TIME_BASIS.valid }]) expect([narrows(window(stated)), windowAt(window(stated), NOW)]).toEqual([false, undefined]);
	});

	it("begins its span before now and states no end where it ends now, so a record written as it is read is in it", () => {
		expect(windowAt(window({ span: "1h" }), NOW)).toEqual({ by: WINDOW_BY.written, basis: TIME_BASIS.generated, from: "2026-12-16T16:00:00.000Z" });
	});

	it("begins its span before the end the route states, and has no beginning where it spans every time before that", () => {
		expect(windowAt(window({ at: ENDED, span: "4h", basis: TIME_BASIS.valid }), NOW)).toEqual({
			by: WINDOW_BY.written,
			basis: TIME_BASIS.valid,
			from: "2026-12-15T11:00:00.000Z",
			to: ENDED,
		});
		expect(windowAt(window({ at: ENDED }), NOW)).toEqual({ by: WINDOW_BY.written, basis: TIME_BASIS.generated, to: ENDED });
	});

	it("states no time basis where an access places a record in it", () => {
		expect(windowAt(window({ span: "1h", by: WINDOW_BY.read, basis: TIME_BASIS.valid }), NOW)).toEqual({ by: WINDOW_BY.read, from: "2026-12-16T16:00:00.000Z" });
	});
});

describe("a window a reader states by its ends", () => {
	it("begins at a time of any past year, to the second, in a window that its address states", () => {
		const from = Date.parse("1953-05-29T11:30:01.000Z");
		const between = windowBetween(from, null, NOW);
		expect(PageWindowSchema.shape.span.safeParse(between.span).success).toBe(true);
		expect(windowAt(window(between), NOW)?.from).toBe(new Date(from).toISOString());
		expect(windowAt(window({ span: "999999999d" }), NOW)?.from).toBe(new Date(FIRST_INSTANT).toISOString());
	});

	it("spans what lies between them, in the longest unit that states it whole", () => {
		expect(windowBetween(Date.parse(ENDED) - 4 * HOUR_MS, Date.parse(ENDED), NOW)).toEqual({ at: ENDED, span: "4h" });
		expect([90_000, 60_000, 86_400_000, 1500, 0].map(spanOf)).toEqual(["90s", "1m", "1d", "2s", "1s"]);
		for (const span of SPANS.filter((span) => span !== EVERY_TIME)) expect(spanMs(spanOf(Number(spanMs(span))))).toBe(spanMs(span));
	});

	it("ends now where only its beginning is stated, and begins at no time where only its end is", () => {
		expect(windowBetween(NOW - HOUR_MS, null, NOW)).toEqual({ at: new Date(NOW).toISOString(), span: "1h" });
		expect(windowBetween(null, Date.parse(ENDED), NOW)).toEqual({ at: ENDED, span: EVERY_TIME });
	});

	it("widened to a record's time holds that time and what it held", () => {
		const wider = (time: number) => windowAt(window(windowWith(window({ at: ENDED, span: "1h" }), time, NOW)), NOW);
		expect(wider(Date.parse(ENDED) - 5 * HOUR_MS)).toMatchObject({ from: "2026-12-15T10:00:00.000Z", to: ENDED });
		expect(wider(Date.parse(ENDED) + HOUR_MS)).toMatchObject({ from: "2026-12-15T14:00:00.000Z", to: "2026-12-15T16:00:00.000Z" });
	});
});

describe("the instant that places a record", () => {
	const record = { sent: "2026-12-01T00:00:00.000Z", [LinkRelations.GENERATED_AT_TIME.rel]: ENDED };
	it("is its generated time, or the time its type states what it records happened", () => {
		expect(placedAt(record, "sent", TIME_BASIS.generated)).toBe(Date.parse(ENDED));
		expect(placedAt(record, "sent", TIME_BASIS.valid)).toBe(Date.parse(record.sent));
		expect(placedAt(record, undefined, TIME_BASIS.valid), "a type that states no such field").toBe(Date.parse(ENDED));
		expect(placedAt({}, undefined, TIME_BASIS.generated)).toBeUndefined();
	});
});

describe("how the page states its window", () => {
	it("names what places a record in it, and each end", () => {
		expect(windowSaid(window({}), NOW, TORONTO)).toBe("records of every time");
		expect(windowSaid(window({ span: "1h" }), NOW, TORONTO)).toBe("records generated from today, 11:00 a.m. to now");
		expect(windowSaid(window({ at: ENDED, basis: TIME_BASIS.valid }), NOW, TORONTO)).toMatch(/^records whose valid time is by Tuesday 10:00/);
		expect(windowSaid(window({ span: "1h", by: WINDOW_BY.accessed }), NOW, TORONTO)).toBe("records read or written from today, 11:00 a.m. to now");
	});

	it("is short on the narrow control: its span, after when it ends where that isn't now", () => {
		expect([{ span: "1h" }, {}].map((stated) => windowLabel(window(stated), NOW, TORONTO))).toEqual(["1h", EVERY_TIME]);
		expect(windowLabel(window({ at: ENDED, span: "4h" }), NOW, TORONTO)).toMatch(/^Dec\.? 15 · 4h$/);
	});
});
