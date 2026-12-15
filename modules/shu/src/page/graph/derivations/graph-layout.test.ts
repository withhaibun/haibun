import { describe, it, expect } from "vitest";
import { computeLayout } from "./graph-layout.js";
import type { NodeMark } from "../domains/graph-scene.js";
import { ganttScale, timeToGanttX, GANTT_DAY_W, GANTT_ROW_H, GANTT_SECTION_GAP, GANTT_SECTION_REACH } from "./gantt-layout.js";

const DAY = 86400000;
const mark = (id: string, role: NodeMark["role"], over: Partial<NodeMark> = {}): NodeMark => ({
	id,
	type: over.type ?? "T",
	kind: over.kind ?? "chip",
	label: id,
	color: "#abc",
	role,
	...over,
});
const day = (d: string): number => Date.parse(d);

describe("computeLayout (backend-neutral layout pass)", () => {
	it("leaves free marks unplaced (force layout owns x/y; z is the recorded depth)", () => {
		const r = computeLayout([mark("a", { kind: "free" }), mark("b", { kind: "free" })]);
		expect(r.placements.size).toBe(0);
		expect(r.adornment).toBeNull();
		expect(r.scale).toBeUndefined();
	});

	it("pins xyz marks at their explicit coordinates", () => {
		const r = computeLayout([mark("p", { kind: "xyz", x: 1, y: 2, z: 3 })]);
		expect(r.placements.get("p")).toEqual({ x: 1, y: 2, z: 3 });
	});

	it("places geo marks by a naive lon→x / lat→y projection", () => {
		const r = computeLayout([mark("g", { kind: "geo", lat: 51, lon: -2 })]);
		const p = r.placements.get("g");
		expect(p?.x).toBeCloseTo(-4); // lon * 2
		expect(p?.y).toBeCloseTo(102); // lat * 2
	});

	it("lays time marks on one shared calendar scale: lanes by start, z centre, zExtent ∝ duration", () => {
		// A 10-day span; durations 2d, 4d, 1d → proportional widths (the bar-width invariant).
		const marks = [
			mark("t2", { kind: "time", start: day("2026-06-04"), end: day("2026-06-08") }, { kind: "box" }), // 4 days
			mark("t1", { kind: "time", start: day("2026-06-01"), end: day("2026-06-03") }, { kind: "box" }), // 2 days, earliest
			mark("t3", { kind: "time", start: day("2026-06-10"), end: day("2026-06-11") }, { kind: "box" }), // 1 day, latest → span end
		];
		const r = computeLayout(marks);
		const span = 10 * DAY;
		const scale = r.scale ?? ganttScale(0, 1);
		expect(scale).toEqual(ganttScale(day("2026-06-01"), day("2026-06-01") + span));
		// Lanes are assigned in start order (t1, t2, t3), from the top lane down by GANTT_ROW_H.
		expect(r.placements.get("t1")?.y).toBeCloseTo(0);
		expect(r.placements.get("t2")?.y).toBeCloseTo(-GANTT_ROW_H);
		expect(r.placements.get("t3")?.y).toBeCloseTo(-2 * GANTT_ROW_H);
		// z is the bar centre on the calendar axis; zExtent ∝ duration, a day GANTT_DAY_W wide.
		expect(r.placements.get("t1")?.z).toBeCloseTo(timeToGanttX((day("2026-06-01") + day("2026-06-03")) / 2, scale));
		expect(r.placements.get("t1")?.zExtent).toBeCloseTo(2 * GANTT_DAY_W);
		expect(r.placements.get("t2")?.zExtent).toBeCloseTo(4 * GANTT_DAY_W);
		expect(r.placements.get("t3")?.zExtent).toBeCloseTo(1 * GANTT_DAY_W);
		// All time bars share x = 0 (the lane axis); time is z.
		expect(r.placements.get("t2")?.x).toBe(0);
	});

	it("emits a calendar-axis adornment above the first lane spanning the scale, with ticks", () => {
		const marks = [
			mark("t1", { kind: "time", start: day("2026-06-01"), end: day("2026-06-05") }, { kind: "box" }),
			mark("t2", { kind: "time", start: day("2026-06-05"), end: day("2026-06-09") }, { kind: "box" }),
		];
		const r = computeLayout(marks);
		expect(r.adornment?.kind).toBe("calendar-axis");
		expect(r.adornment?.baseY).toBeCloseTo(GANTT_ROW_H);
		expect(r.adornment?.zMin).toBeCloseTo(-4 * GANTT_DAY_W);
		expect(r.adornment?.zMax).toBeCloseTo(4 * GANTT_DAY_W);
		expect(r.adornment?.ticks.length ?? 0).toBeGreaterThan(0);
	});

	it("groups the lanes by section, in the order of each section's first start, under a heading titled by its record", () => {
		const inSection = (id: string, start: string, section: string) =>
			mark(id, { kind: "time", start: day(start), end: day(start) + DAY, section: { id: section, title: `the ${section}` } }, { kind: "box" });
		const r = computeLayout([inSection("b1", "2026-06-02", "b"), inSection("a1", "2026-06-01", "a"), inSection("b2", "2026-06-01", "b"), inSection("a2", "2026-06-03", "a")]);
		const lanes = ["a1", "a2", "b2", "b1"].map((id) => r.placements.get(id)?.y);
		// Each section's first row stands a section gap below the row before it, and its next row a row below that.
		const firstA = -GANTT_SECTION_GAP;
		const firstB = firstA - GANTT_ROW_H - GANTT_SECTION_GAP;
		expect(lanes).toEqual([firstA, firstA - GANTT_ROW_H, firstB, firstB - GANTT_ROW_H]);
		expect(r.adornment?.sections).toEqual([
			{ y: firstA + GANTT_SECTION_REACH, title: "the a" },
			{ y: firstB + GANTT_SECTION_REACH, title: "the b" },
		]);
	});

	it("heads the section of a mark without a time after the sections with times", () => {
		const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
		const r = computeLayout([
			mark("person", { kind: "free", section: { id: "p", title: "People" } }),
			mark("task", { kind: "time", start: day("2026-06-01"), end: day("2026-06-02"), section: { id: "t", title: "Tasks" } }, { kind: "box" }),
			mark("note", { kind: "free", section: { id: "t", title: "Tasks" } }),
		]);
		const tasks = -GANTT_SECTION_GAP;
		const people = tasks - GANTT_ROW_H - GANTT_SECTION_GAP;
		expect(r.adornment?.sections).toEqual([
			{ y: tasks + GANTT_SECTION_REACH, title: "Tasks" },
			{ y: people + GANTT_SECTION_REACH, title: "People" },
		]);
		expect(["task", "note", "person"].map((id) => r.placements.get(id)?.y)).toEqual([tasks, tasks - GANTT_ROW_H, people]);
	});

	it("places a free mark in a mixed set on the calendar's plane, in a lane below the dated ones at the axis start", () => {
		const r = computeLayout([mark("person", { kind: "free" }), mark("task", { kind: "time", start: 0, end: DAY }, { kind: "box" })]);
		expect(r.placements.get("person")).toEqual({ x: 0, y: -GANTT_ROW_H, z: r.adornment?.zMin });
	});
});
