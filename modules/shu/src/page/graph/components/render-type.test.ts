import { DAY_MS as DAY } from "@haibun/core/lib/actuality/domains/record-time.js";
import { ganttScale } from "../derivations/gantt-layout.js";
import { describe, it, expect } from "vitest";
import { buildRenderTypeRegistry, DEFAULT_LINK_WIDTH, type RenderTypeDeps, type TStructureDeps } from "./render-type.js";
import { GRAPH_LINK_CURVATURE } from "../derivations/ego-layout.js";
import { LAYERED_Z_FACTOR } from "../derivations/layered-solver.js";
import { INTERVAL_LAYOUT, type TIntervalModel } from "../derivations/interval-model.js";
import { VIEW } from "../domains/views.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";

// Every choice a view type makes about its own axes, plane and labels follows from what the view type declares, so the scene can
// draw any of them without testing which one it holds. These tests read those declarations through the registry the scene builds.

const rows: [TRecordName, TRecordName] = [
	{ label: "muskeg-action", id: "a" },
	{ label: "muskeg-action", id: "b" },
];

/** A calendar's model that places `places`, on `scale`, with the records at each end and those undated. */
const calendar = (over: Partial<TIntervalModel> = {}): TIntervalModel => ({
	layout: INTERVAL_LAYOUT.timeline,
	places: new Map(),
	order: [],
	lanes: [],
	edges: new Set(),
	spans: new Map(),
	ruler: null,
	first: [],
	last: [],
	undated: [],
	extent: null,
	...over,
});

const registry = (deps: Partial<RenderTypeDeps> = {}, structure: Partial<TStructureDeps> = {}) =>
	buildRenderTypeRegistry(
		{ intervals: () => undefined, drawnSummary: () => ({ records: [], effort: { ms: 0, records: [] } }), ...deps },
		{ nodes: () => [], edges: () => [], ...structure },
	);

describe("what each view type declares about its own drawing", () => {
	it("gantt draws a timeline, the calendar a calendar and the sequence lifelines, and every other view draws no lanes", () => {
		const r = registry();
		expect(r.get(VIEW.gantt)?.intervals).toBe(INTERVAL_LAYOUT.timeline);
		expect(r.get(VIEW.calendar)?.intervals).toBe(INTERVAL_LAYOUT.calendar);
		expect(r.get(VIEW.sequence)?.intervals).toBe(INTERVAL_LAYOUT.lifelines);
		for (const v of [VIEW.force, VIEW.td, VIEW.lr, VIEW.spine]) expect(r.get(v)?.intervals).toBeUndefined();
	});

	it("offers grouping in the free views, which place nodes in group cells, and in gantt, which sections its lanes, and not in the calendar or the sequence", () => {
		const r = registry();
		expect([VIEW.force, VIEW.gantt, VIEW.calendar, VIEW.sequence].map((v) => r.get(v)?.offersGrouping)).toEqual([true, true, false, false]);
	});
});

describe("the axis legend names what the axes mean, and only a calendar's do", () => {
	const scale = ganttScale(Date.UTC(2026, 0, 5), Date.UTC(2026, 0, 5) + 3 * DAY);

	it("gantt names the calendar span it placed its bars on with the records at each end, the ones no record dates, and what the drawn records state together", () => {
		const effort = { ms: 90 * 60_000, records: [rows[0]] };
		const gantt = registry({ intervals: () => calendar({ scale, first: ["a"], last: ["b"], undated: ["b", "reference"] }), drawnSummary: () => ({ records: rows, effort }) }).get(
			VIEW.gantt,
		);
		expect(gantt?.axisLegend()).toEqual({
			from: { day: "2026-01-05", records: [rows[0]] },
			to: { day: "2026-01-08", records: [rows[1]] },
			records: rows,
			undated: [rows[1]],
			effort,
		});
	});

	it("a calendar states the day its repeats are drawn to and the records that repeat, where it leaves any out, and has no legend otherwise", () => {
		const legendOf = (over: Partial<TIntervalModel>) =>
			registry({ intervals: () => calendar(over), drawnSummary: () => ({ records: rows, effort: { ms: 0, records: [] } }) })
				.get(VIEW.calendar)
				?.axisLegend();
		expect(legendOf({ repeatsUntil: { time: Date.UTC(2026, 0, 9, 12), ids: ["b"] } })).toEqual({ repeatsUntil: { day: "2026-01-09", records: [rows[1]] } });
		expect(legendOf({})).toBeNull();
	});

	it("a gantt without a calendar doesn't have a legend, since it doesn't have a span to name", () => {
		expect(registry().get(VIEW.gantt)?.axisLegend()).toBeNull();
	});

	it("every other view leaves its axes unnamed", () => {
		const r = registry({ intervals: () => calendar({ scale }) });
		for (const v of [VIEW.force, VIEW.td, VIEW.lr, VIEW.spine]) expect(r.get(v)?.axisLegend()).toBeNull();
	});
});

describe("a layered view shows which way its ranks read", () => {
	it("top-down advances along y and left-right along x", () => {
		const r = registry();
		expect(r.get(VIEW.td)?.layeredFlow()).toEqual({ direction: "td", flowAxis: "y" });
		expect(r.get(VIEW.lr)?.layeredFlow()).toEqual({ direction: "lr", flowAxis: "x" });
	});

	it("a view that is not a layered flow doesn't have one", () => {
		const r = registry();
		for (const v of [VIEW.force, VIEW.gantt, VIEW.sequence, VIEW.spine]) expect(r.get(v)?.layeredFlow()).toBeNull();
	});
});

describe("depth factor and per-link geometry defaults vs spine overrides", () => {
	it("compresses depth on td, lr, and spine while keeping unit depth on force", () => {
		const r = registry();
		expect(r.get(VIEW.force)?.zFactor).toBe(1);
		expect(r.get(VIEW.td)?.zFactor).toBe(LAYERED_Z_FACTOR);
		expect(r.get(VIEW.lr)?.zFactor).toBe(LAYERED_Z_FACTOR);
		expect(r.get(VIEW.spine)?.zFactor).toBe(LAYERED_Z_FACTOR);
	});

	it("keeps uniform default link geometry on existing views and distinguishes trunk, branch, and cross links on spine", () => {
		const r = registry(
			{},
			{
				nodes: () => [
					{ id: "s0", type: "SeqPath", __t: 1 },
					{ id: "s1", type: "SeqPath", __t: 2 },
					{ id: "b0", type: "LogMessage", __t: 3 },
					{ id: "p0", type: "Principal", __t: 4 },
				],
				edges: () => [
					{ from: "s1", to: "s0", predicate: "precededBy" },
					{ from: "b0", to: "s0", predicate: "isPartOf" },
					{ from: "s0", to: "p0", predicate: "performedBy" },
				],
			},
		);
		const trunkLink = { source: "s1", target: "s0", predicate: "precededBy" };
		const branchLink = { source: "b0", target: "s0", predicate: "isPartOf" };
		const crossLink = { source: "s0", target: "p0", predicate: "performedBy" };
		for (const v of [VIEW.force, VIEW.td, VIEW.lr, VIEW.gantt, VIEW.calendar, VIEW.sequence]) {
			expect(r.get(v)?.linkWidth(trunkLink)).toBe(DEFAULT_LINK_WIDTH);
			expect(r.get(v)?.linkCurvature(trunkLink)).toBe(GRAPH_LINK_CURVATURE);
		}
		const spine = r.get(VIEW.spine);
		expect(spine?.linkWidth(trunkLink)).toBeGreaterThan(spine?.linkWidth(branchLink) ?? 0);
		expect(spine?.linkWidth(branchLink)).toBeGreaterThan(spine?.linkWidth(crossLink) ?? 0);
		expect(spine?.linkCurvature(trunkLink)).toBeLessThan(spine?.linkCurvature(branchLink) ?? 0);
		expect(spine?.linkCurvature(branchLink)).toBeLessThan(spine?.linkCurvature(crossLink) ?? 0);
	});
});

describe("a lane view's placement and its mark come from the one interval model", () => {
	const r = registry({
		intervals: () =>
			calendar({
				places: new Map([
					["task-1", { y: 10, z: 40, zExtent: 20 }],
					["person", { y: -4, z: -10 }],
				]),
			}),
	});
	const node = (id: string) => ({ id, name: id, type: "Thing", isCluster: false });

	it("the lane the force pulls to and the depth the node is placed at are the same reading, on the lane plane", () => {
		expect(r.get(VIEW.gantt)?.lanePlacement("task-1")).toEqual({ x: 0, y: 10, z: 40 });
	});

	it("a placed span is drawn as a box as long as the span, and a record without one as a chip", () => {
		expect(r.get(VIEW.gantt)?.markOf(node("task-1"))).toMatchObject({ kind: "box", zExtent: 20 });
		expect(r.get(VIEW.gantt)?.markOf(node("person"))).toMatchObject({ kind: "chip" });
	});

	it("a record the model doesn't place has no lane", () => {
		expect(r.get(VIEW.gantt)?.lanePlacement("task-2")).toBeUndefined();
	});
});
