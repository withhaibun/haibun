import { describe, it, expect } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import {
	timeToGanttX,
	ganttBarSpan,
	ganttAxisTicks,
	ganttExtentOf,
	ganttScale,
	laneGapsOf,
	laneExtent,
	GANTT_DAY_W,
	GANTT_FRAME_ROWS,
	GANTT_MIN_BAR_W,
	GANTT_ROW_H,
	GANTT_RULER_LABEL_Y,
	GANTT_WORLD_W,
} from "./gantt-layout.js";

const DAY = 86400000;
const scale = ganttScale(Date.parse("2026-06-01T00:00:00.000Z"), Date.parse("2026-06-11T00:00:00.000Z"));

describe("gantt-layout time ⇄ x mapping (the drag-to-reschedule math)", () => {
	it("places the axis min at the left edge and the span end at the right edge, a day `GANTT_DAY_W` wide, and a short span `GANTT_WORLD_W` wide", () => {
		expect(scale.width).toBe(10 * GANTT_DAY_W);
		expect(timeToGanttX(scale.min, scale)).toBeCloseTo(-scale.width / 2);
		expect(timeToGanttX(scale.min + scale.span, scale)).toBeCloseTo(scale.width / 2);
		expect(ganttScale(0, DAY).width).toBe(GANTT_WORLD_W);
	});

	it("dropping a bar at the axis centre reschedules it to the mid-span, keeping its 2-day width", () => {
		const w = ((2 * DAY) / scale.span) * scale.width; // a 2-day bar's world width
		const { start, end } = ganttBarSpan(0, w, scale); // centre x → mid of [min, min+span] = 2026-06-06
		expect(start).toBe(Date.parse("2026-06-05T00:00:00.000Z"));
		expect(end).toBe(Date.parse("2026-06-07T00:00:00.000Z"));
	});

	it("round-trips: a bar centred at timeToGanttX(t) reschedules back to a span centred on t", () => {
		const start = Date.parse("2026-06-03T00:00:00.000Z");
		const end = Date.parse("2026-06-07T00:00:00.000Z"); // 4-day task, midpoint 2026-06-05
		const w = ((end - start) / scale.span) * scale.width;
		const centerX = timeToGanttX((start + end) / 2, scale);
		expect(ganttBarSpan(centerX, w, scale)).toEqual({ start, end });
	});
});

describe("ganttAxisTicks (calendar marks sized to the span, for a draggable date reference)", () => {
	it("uses daily marks, aligned to UTC midnight, for a short span", () => {
		const ticks = ganttAxisTicks(ganttScale(Date.parse("2026-06-01T00:00:00.000Z"), Date.parse("2026-06-06T00:00:00.000Z")));
		expect(ticks.map((t) => t.label)).toEqual(["06-01", "06-02", "06-03", "06-04", "06-05", "06-06"]);
		expect(itemAt(ticks, 0).z).toBeCloseTo((-5 * GANTT_DAY_W) / 2); // first tick at the axis min
	});

	it("steps up to a coarser day interval as the span grows (≈8 marks max)", () => {
		const ticks = ganttAxisTicks(ganttScale(Date.parse("2026-01-01T00:00:00.000Z"), Date.parse("2026-01-01T00:00:00.000Z") + 100 * DAY));
		expect(ticks.length).toBeLessThanOrEqual(TARGET_OK);
		expect(ticks.every((t, i) => i === 0 || (t.ms - itemAt(ticks, i - 1).ms) % (14 * DAY) === 0)).toBe(true); // 14-day step
	});

	it("walks calendar months (UTC, without drift) for a multi-month span", () => {
		const ticks = ganttAxisTicks(ganttScale(Date.parse("2026-01-15T00:00:00.000Z"), Date.parse("2026-01-15T00:00:00.000Z") + 200 * DAY));
		expect(ticks.map((t) => t.label)).toEqual(["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08"]);
	});
});

const TARGET_OK = 9; // ~8 target ticks + the trailing boundary

describe("the extent a camera frames over lane-placed marks", () => {
	it("centres the lanes and the spans in time, each half padded, and states null for a set without a mark", () => {
		const spans = [
			{ y: 0, zFrom: -10, zTo: 0 },
			{ y: 20, zFrom: 5, zTo: 30 },
		];
		expect(laneExtent(spans, { lane: 2, time: 1 })).toEqual({ cy: 10, cz: 10, halfH: 12, halfW: 21 });
		expect(laneExtent([], { lane: 2, time: 1 })).toBeNull();
	});

	it("reads a gantt bar's span from its centre and length, with the ruler's dates above it and a row of room below", () => {
		const top = GANTT_RULER_LABEL_Y + GANTT_ROW_H / 2;
		expect(ganttExtentOf([{ y: 0, z: 10, zLen: 20, start: 0, end: 1, dated: true }])).toEqual({ cy: (top - GANTT_ROW_H) / 2, cz: 10, halfH: (top + GANTT_ROW_H) / 2, halfW: 10 });
	});

	it("frames the ruler and the top rows of a chart that holds more, as a window a reader pans down", () => {
		const rows = Array.from({ length: 100 }, (_, i) => ({ y: -i * GANTT_ROW_H, z: 0, zLen: 20, start: 0, end: 1, dated: true }));
		const top = GANTT_RULER_LABEL_Y + GANTT_ROW_H / 2;
		const half = (GANTT_FRAME_ROWS * GANTT_ROW_H) / 2;
		expect(ganttExtentOf(rows)).toEqual({ cy: top - half, cz: 0, halfH: half, halfW: 10, window: true });
	});
});

describe("the room from a bar to the next bar of its lane, which a name past its bar is cut to", () => {
	it("states it for each bar in its order, and none for the latest bar of a lane", () => {
		const bars = [
			{ y: 0, z: 0, zLen: 10 }, // lane 0: spans -5..5, and the next of its lane starts at 15
			{ y: 20, z: 100, zLen: 10 }, // a lane of one bar
			{ y: 0, z: 20, zLen: 10 }, // lane 0: spans 15..25, the latest of its lane
		];
		expect(laneGapsOf(bars)).toEqual([10, undefined, undefined]);
	});

	it("measures a bar shorter than the least length a view paints it at, and reports the overlap of bars that overlap", () => {
		expect(
			laneGapsOf([
				{ y: 0, z: 0, zLen: 0 },
				{ y: 0, z: 6, zLen: 0 },
			]),
			"each bar's drawn length floors at the paint's",
		).toEqual([6 - GANTT_MIN_BAR_W, undefined]);
		expect(
			laneGapsOf([
				{ y: 0, z: 0, zLen: 20 },
				{ y: 0, z: 2, zLen: 20 },
			]),
			"the later bar started before this one ended",
		).toEqual([-18, undefined]);
	});
});
