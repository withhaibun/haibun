import { ganttScale } from "../derivations/gantt-layout.js";
import { describe, it, expect } from "vitest";
import { buildRenderTypeRegistry, DEFAULT_LINK_WIDTH, type RenderTypeDeps, type SeqRenderDeps } from "./render-type.js";
import { GRAPH_LINK_CURVATURE } from "../derivations/ego-layout.js";
import { LAYERED_Z_FACTOR } from "../derivations/layered-solver.js";
import { VIEW } from "../domains/views.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { GanttTarget } from "../derivations/gantt-layout.js";

// Every choice a view type makes about its own axes, plane and labels is declared on the view type, so the scene can
// draw any of them without testing which one it holds. These tests read those declarations through the registry the
// scene builds, so a new view type that omits one is visible here rather than in a scene branch.

const DAY = 86_400_000;
const target = (start: number, len: number): GanttTarget => ({ y: 10, z: start + len / 2, start, end: start + len, zLen: len, dated: true });

const placementOf = (scale?: ReturnType<typeof ganttScale>, ids: { first?: string[]; last?: string[]; undated?: string[] } = {}) => ({
	scale,
	first: [],
	last: [],
	undated: [],
	...ids,
});
const rows: [TRecordName, TRecordName] = [
	{ label: "muskeg-action", id: "a" },
	{ label: "muskeg-action", id: "b" },
];

const registry = (deps: Partial<RenderTypeDeps> = {}, seq: Partial<SeqRenderDeps> = {}) =>
	buildRenderTypeRegistry(
		{
			ganttTarget: () => undefined,
			lanePlace: () => undefined,
			ganttPlacement: () => placementOf(),
			drawnSummary: () => ({ records: [], effort: { ms: 0, records: [] } }),
			...deps,
		},
		{ seqNodes: () => [], seqEdges: () => [], seqOptions: () => ({ labelOf: (id) => id, actorEdges: { from: new Set(), to: new Set() } }), ...seq },
	);

describe("what each view type declares about its own drawing", () => {
	it("only the sequence draws in one plane, and it shows which", () => {
		const r = registry();
		expect(r.get(VIEW.sequence)?.lanePlaneX).toBe(0);
		expect(r.get(VIEW.gantt)?.lanePlaneX).toBe(0);
		for (const v of [VIEW.force, VIEW.td, VIEW.lr, VIEW.spine]) expect(r.get(v)?.lanePlaneX).toBeUndefined();
	});

	it("only the sequence caps a node with its label, since a participant's name heads its lifeline", () => {
		const r = registry();
		expect(r.get(VIEW.sequence)?.capsNodeLabels).toBe(true);
		for (const v of [VIEW.force, VIEW.td, VIEW.lr, VIEW.gantt, VIEW.spine]) expect(r.get(v)?.capsNodeLabels).toBe(false);
	});

	it("only gantt draws a calendar ruler: the sequence's lifelines are its actor chips", () => {
		const r = registry();
		expect(r.get(VIEW.gantt)?.drawsCalendarAxis).toBe(true);
		for (const v of [VIEW.force, VIEW.td, VIEW.lr, VIEW.sequence, VIEW.spine]) expect(r.get(v)?.drawsCalendarAxis).toBe(false);
	});

	it("offers grouping in the free views, which place nodes in group cells, and in gantt, which sections its lanes, and not in the sequence", () => {
		const r = registry();
		expect([VIEW.force, VIEW.gantt, VIEW.sequence].map((v) => r.get(v)?.offersGrouping)).toEqual([true, true, false]);
	});

	it("only gantt reads whole the types it places: it places a task after its prerequisites, which a sample may leave out", () => {
		const r = registry();
		expect(r.get(VIEW.gantt)?.readsWhole).toBe(true);
		for (const v of [VIEW.force, VIEW.td, VIEW.lr, VIEW.sequence, VIEW.spine]) expect(r.get(v)?.readsWhole).toBe(false);
	});
});

describe("the axis legend names what the axes mean, and only gantt's do", () => {
	const scale = ganttScale(Date.UTC(2026, 0, 5), Date.UTC(2026, 0, 5) + 3 * DAY);

	it("gantt names the calendar span it placed its bars on with the records at each end, the ones no record dates, and what the drawn records state together", () => {
		const effort = { ms: 90 * 60_000, records: [rows[0]] };
		const gantt = registry({
			ganttPlacement: () => placementOf(scale, { first: ["a"], last: ["b"], undated: ["b", "reference"] }),
			drawnSummary: () => ({ records: rows, effort }),
		}).get(VIEW.gantt);
		expect(gantt?.axisLegend()).toEqual({
			from: { day: "2026-01-05", records: [rows[0]] },
			to: { day: "2026-01-08", records: [rows[1]] },
			records: rows,
			undated: [rows[1]],
			effort,
		});
	});

	it("a gantt without a calendar doesn't have a legend, since it doesn't have a span to name", () => {
		expect(registry().get(VIEW.gantt)?.axisLegend()).toBeNull();
	});

	it("every other view leaves its axes unnamed", () => {
		const r = registry({ ganttPlacement: () => placementOf(scale) });
		for (const v of [VIEW.force, VIEW.td, VIEW.lr, VIEW.sequence, VIEW.spine]) expect(r.get(v)?.axisLegend()).toBeNull();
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
				seqNodes: () => [
					{ id: "s0", type: "SeqPath", __t: 1 },
					{ id: "s1", type: "SeqPath", __t: 2 },
					{ id: "b0", type: "LogMessage", __t: 3 },
					{ id: "p0", type: "Principal", __t: 4 },
				],
				seqEdges: () => [
					{ from: "s1", to: "s0", predicate: "precededBy" },
					{ from: "b0", to: "s0", predicate: "isPartOf" },
					{ from: "s0", to: "p0", predicate: "performedBy" },
				],
			},
		);
		const trunkLink = { source: "s1", target: "s0", predicate: "precededBy" };
		const branchLink = { source: "b0", target: "s0", predicate: "isPartOf" };
		const crossLink = { source: "s0", target: "p0", predicate: "performedBy" };
		for (const v of [VIEW.force, VIEW.td, VIEW.lr, VIEW.gantt, VIEW.sequence]) {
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

describe("a gantt bar's placement and its span come from the one target", () => {
	const start = Date.UTC(2026, 0, 5);
	const t = target(start, 2 * DAY);
	const r = registry({ ganttTarget: (id) => (id === "task-1" ? t : undefined), lanePlace: (id) => (id === "task-1" ? { y: t.y, z: t.z } : undefined) });

	it("the lane the force pulls to and the depth the node is placed at are the same reading", () => {
		expect(r.get(VIEW.gantt)?.lanePlacement("task-1")).toEqual({ y: 10, z: start + DAY });
	});

	it("the bar's span is the calendar context its type presenter paints from", () => {
		expect(r.get(VIEW.gantt)?.markTime("task-1")).toEqual({ start, end: start + 2 * DAY, zExtent: 2 * DAY });
	});

	it("a node without a target is a point in time, not a bar", () => {
		expect(r.get(VIEW.gantt)?.lanePlacement("task-2")).toBeUndefined();
		expect(r.get(VIEW.gantt)?.markTime("task-2")).toBeUndefined();
	});
});
