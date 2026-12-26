import { DAY_MS as DAY } from "@haibun/core/lib/actuality/domains/record-time.js";
import { ganttScale } from "../derivations/gantt-layout.js";
import { describe, it, expect } from "vitest";
import { LayoutTween } from "../machines/layout-tween.js";
import { awaitingSpatialSurface, sceneModes, DEFAULT_LINK_WIDTH, type TSceneReads, type TStructureReads } from "./scene-mode.js";
import { LAYERED_Z_FACTOR } from "../derivations/layered-solver.js";
import type { TIntervalModel } from "../derivations/interval-model.js";
import type { FGLink, FGNode, XYZ } from "../domains/graph-types.js";
import { VIEW, VIEW_TYPES, type ViewType } from "../domains/views.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";

// Every choice a layout makes about its axes, plane, marks and edges is its mode's, so the scene draws any of them without testing which one it
// holds. These tests read each mode as the scene does.

const rows: [TRecordName, TRecordName] = [
	{ label: "muskeg-action", id: "a" },
	{ label: "muskeg-action", id: "b" },
];

/** An interval model that places nothing, with what `over` states. */
const model = (over: Partial<TIntervalModel> = {}): TIntervalModel => ({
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

const FREE: ViewType[] = [VIEW.force, VIEW.td, VIEW.lr, VIEW.spine];
const LANES: ViewType[] = [VIEW.gantt, VIEW.calendar, VIEW.sequence];
const RECORD_PLACED: ViewType[] = [...LANES, VIEW.map, VIEW.globe];

const modes = (reads: Partial<TSceneReads> = {}, structure: Partial<TStructureReads> = {}) =>
	sceneModes({ intervals: () => undefined, drawnSummary: () => ({ records: [], effort: { ms: 0, records: [] } }), ...reads }, { nodes: () => [], edges: () => [], ...structure });

describe("what each view type declares about its own drawing", () => {
	it("draws the gantt, the calendar and the sequence on lanes, and no other view", () => {
		const all = modes();
		expect(VIEW_TYPES.filter((v) => all[v].onLanes)).toEqual(LANES);
	});

	it("places x and y in every mode, and also z in the flat map and globe so nodes glide onto their surface", () => {
		const all = modes();
		for (const v of VIEW_TYPES) expect(all[v].placedAxes).toEqual(v === VIEW.map || v === VIEW.globe ? ["x", "y", "z"] : ["x", "y"]);
	});

	it("computes each place from the node's record in lane views and the flat map, where neither a drop nor a chosen node moves it", () => {
		const all = modes();
		expect(VIEW_TYPES.filter((v) => all[v].placesByRecord)).toEqual(RECORD_PLACED);
	});

	it("reads every task in the views that place by date, and heads the lanes with actors in the sequence", () => {
		const all = modes();
		expect(VIEW_TYPES.filter((v) => all[v].readsTasksWhole)).toEqual([VIEW.gantt, VIEW.calendar]);
		expect(VIEW_TYPES.filter((v) => all[v].lanesAreActors)).toEqual([VIEW.sequence]);
	});

	it("aims each lane view at its own frame, which its fit returns to, and keeps the reader's orbit as it fits a free view", () => {
		const all = modes();
		for (const v of LANES) expect(all[v].fitMove).toBe(all[v].reframe);
		for (const v of FREE) expect([all[v].reframe, all[v].fitMove]).toEqual(["front", "fit"]);
	});

	it("turns off, in a lane view, the options that would move a record off its lane or its time, and leaves every option to the reader in a free view", () => {
		const all = modes();
		for (const v of LANES) expect(all[v].forces).toEqual({ grouped: false, flatten: false, labelAsZ: false });
		for (const v of FREE) expect(all[v].forces).toEqual({});
	});

	it("offers grouping in the free views, which place nodes in group cells, and in gantt, which sections its lanes, and not in the calendar or the sequence", () => {
		const all = modes();
		expect([VIEW.force, VIEW.gantt, VIEW.calendar, VIEW.sequence].map((v) => all[v].offersGrouping)).toEqual([true, true, false, false]);
	});
});

describe("the axis legend names what the axes mean, and only a calendar's do", () => {
	const scale = ganttScale(Date.UTC(2026, 0, 5), Date.UTC(2026, 0, 5) + 3 * DAY);

	it("gantt names the calendar span it placed its bars on with the records at each end, the ones no record dates, and what the drawn records state together", () => {
		const effort = { ms: 90 * 60_000, records: [rows[0]] };
		const gantt = modes({ intervals: () => model({ scale, first: ["a"], last: ["b"], undated: ["b", "reference"] }), drawnSummary: () => ({ records: rows, effort }) })[VIEW.gantt];
		expect(gantt.axisLegend()).toEqual({
			from: { day: "2026-01-05", records: [rows[0]] },
			to: { day: "2026-01-08", records: [rows[1]] },
			records: rows,
			undated: [rows[1]],
			effort,
		});
	});

	it("a calendar states the day its repeats are drawn to and the records that repeat, where it leaves any out, and has no legend otherwise", () => {
		const legendOf = (over: Partial<TIntervalModel>) =>
			modes({ intervals: () => model(over), drawnSummary: () => ({ records: rows, effort: { ms: 0, records: [] } }) })[VIEW.calendar].axisLegend();
		expect(legendOf({ repeatsUntil: { time: Date.UTC(2026, 0, 9, 12), ids: ["b"] } })).toEqual({ repeatsUntil: { day: "2026-01-09", records: [rows[1]] } });
		expect(legendOf({})).toBeNull();
	});

	it("a gantt without a calendar doesn't have a legend, since it doesn't have a span to name", () => {
		expect(modes()[VIEW.gantt].axisLegend()).toBeNull();
	});

	it("every other view leaves its axes unnamed", () => {
		const all = modes({ intervals: () => model({ scale }) });
		for (const v of [VIEW.force, VIEW.td, VIEW.lr, VIEW.spine]) expect(all[v].axisLegend()).toBeNull();
	});

	it("returns placed records, out-of-picture records, and capped density areas for the flat map when legend data is loaded", () => {
		const map = modes({
			drawnSummary: () => ({ records: rows, effort: { ms: 0, records: [] } }),
			mapPlacement: () => ({
				places: new Map([
					["a", { x: 1, y: 2 }],
					["b", { x: 10, y: 20, unplaced: true }],
				]),
				legend: { cells: [{ cell: "dpz", label: "43.6°N, 79.4°W", recordIds: ["a"] }], omittedCells: 0, attribution: "Natural Earth" },
			}),
		})[VIEW.map];
		expect(map.axisLegend()).toEqual({
			placed: [rows[0]],
			unplaced: [rows[1]],
			cells: [{ cell: "dpz", label: "43.6°N, 79.4°W", records: [rows[0]] }],
			omittedCells: 0,
			attribution: "Natural Earth",
		});
		expect(modes()[VIEW.map].axisLegend()).toBeNull();
	});

	it("returns placed coordinates, depth, and legend from GlobeMode when globePlacement is supplied", () => {
		const globe = modes({
			drawnSummary: () => ({ records: rows, effort: { ms: 0, records: [] } }),
			globePlacement: () => ({
				places: new Map([
					["a", { x: 0, y: 0, z: 120 }],
					["b", { x: 144, y: 72, z: 0, unplaced: true }],
				]),
				legend: { cells: [{ cell: "dpz", label: "43.6°N, 79.4°W", recordIds: ["a"] }], omittedCells: 0, attribution: "Natural Earth" },
			}),
		})[VIEW.globe];
		expect(globe.usesGlobeSurface).toBe(true);
		expect(globe.usesMapSurface).toBe(false);
		expect(globe.placeOf("a")).toEqual({ x: 0, y: 0, z: 120 });
		expect(globe.depthOf("a", 350)).toBe(120);
		expect(globe.axisLegend()).toEqual({
			placed: [rows[0]],
			unplaced: [rows[1]],
			cells: [{ cell: "dpz", label: "43.6°N, 79.4°W", records: [rows[0]] }],
			omittedCells: 0,
			attribution: "Natural Earth",
		});
		expect(modes()[VIEW.globe].axisLegend()).toBeNull();
	});
});

describe("the depth and the edges of a free view", () => {
	const trunk: FGLink = { source: "s1", target: "s0", predicate: "precededBy" };
	const branch: FGLink = { source: "b0", target: "s0", predicate: "isPartOf" };
	const cross: FGLink = { source: "s0", target: "p0", predicate: "performedBy" };
	const all = modes(
		{},
		{
			nodes: () => [
				{ id: "s0", type: "SeqPath", __t: 1 },
				{ id: "s1", type: "SeqPath", __t: 2 },
				{ id: "b0", type: "LogMessage", __t: 3 },
				{ id: "p0", type: "Principal", __t: 4 },
			],
			edges: () => [trunk, branch, cross].map(({ source, target, predicate }) => ({ from: String(source), to: String(target), predicate })),
		},
	);
	const nowhere = (): never => {
		throw new Error("a free view's edge joins its marks' centres, so it reads no node");
	};
	/** How far the edge `link` bends off the line between its ends, for each unit of that line's length. */
	const bendOf = (view: ViewType, link: FGLink): number => {
		const { shape } = all[view].routeOf(link, { x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, nowhere);
		return shape.kind === "bend" ? Math.abs(shape.control.y) / 10 : 0;
	};

	it("draws a part of the recorded depth in the views that read a structure, and all of it in the force view", () => {
		expect(all[VIEW.force].depthOf("s0", 100)).toBe(100);
		for (const v of [VIEW.td, VIEW.lr, VIEW.spine]) expect(all[v].depthOf("s0", 100)).toBe(100 * LAYERED_Z_FACTOR);
	});

	it("draws every edge alike, and in the spine a trunk wider and straighter than a branch, and a branch than a cross link", () => {
		for (const v of VIEW_TYPES.filter((view) => view !== VIEW.spine))
			expect(new Set([trunk, branch, cross].map((link) => all[v].linkWidth(link)))).toEqual(new Set([DEFAULT_LINK_WIDTH]));
		for (const v of [VIEW.force, VIEW.td, VIEW.lr]) expect(new Set([trunk, branch, cross].map((link) => bendOf(v, link))).size).toBe(1);
		const drawn = [trunk, branch, cross].map((link) => ({ width: all[VIEW.spine].linkWidth(link), bend: bendOf(VIEW.spine, link) }));
		expect(drawn.map(({ width }) => width)).toEqual(drawn.map(({ width }) => width).toSorted((a, b) => b - a));
		expect(drawn.map(({ bend }) => bend)).toEqual(drawn.map(({ bend }) => bend).toSorted((a, b) => a - b));
		expect(new Set(drawn.map(({ width }) => width)).size + new Set(drawn.map(({ bend }) => bend)).size).toBe(6);
	});
});

describe("a lane view's placement, marks, edges and drags come from the one interval model", () => {
	const scale = ganttScale(Date.UTC(2026, 0, 5), Date.UTC(2026, 0, 15));
	const placed = model({
		scale,
		places: new Map([
			["task-1", { y: 10, z: 40, zExtent: 20 }],
			["person", { y: -4, z: -10 }],
		]),
		spans: new Map([["task-1", { start: Date.UTC(2026, 0, 6), end: Date.UTC(2026, 0, 7), dated: true }]]),
	});
	const all = modes({ intervals: () => placed });
	const node = (id: string, at: XYZ = { x: 0, y: 0, z: 0 }): FGNode & XYZ => ({ id, name: id, type: "Thing", isCluster: false, ...at });
	const nodeOf = (end: string | FGNode): FGNode => (typeof end === "string" ? node(end) : end);

	it("places a node where the model states, the lane and the time in one reading, and a node off the lanes on the front plane", () => {
		expect(all[VIEW.gantt].placeOf("task-1")).toEqual({ x: 0, y: 10, z: 40 });
		expect(all[VIEW.gantt].depthOf("task-1", 300), "the depth by the reader's basis isn't drawn").toBe(40);
		expect(all[VIEW.gantt].placeOf("task-2")).toBeUndefined();
		expect(all[VIEW.gantt].depthOf("task-2", 300)).toBe(0);
	});

	it("draws a placed span as a box as long as the span, and a record without one as a chip", () => {
		expect(all[VIEW.gantt].markOf(node("task-1"))).toMatchObject({ kind: "box", zExtent: 20 });
		expect(all[VIEW.gantt].markOf(node("person"))).toMatchObject({ kind: "chip" });
	});

	it("runs an edge between the sides of its marks, and in the sequence straight along its source's row", () => {
		const link: FGLink = { source: "task-1", target: "person", predicate: "requires" };
		const [start, end] = [
			{ x: 0, y: 10, z: 40 },
			{ x: 0, y: -4, z: -10 },
		];
		expect(all[VIEW.gantt].routeOf(link, start, end, nodeOf)).toMatchObject({ start: { z: 30 }, end, shape: { kind: "elbow" } });
		expect(all[VIEW.sequence].routeOf(link, start, end, nodeOf)).toMatchObject({ start, end: { y: -4, z: 40 }, shape: { kind: "line" } });
	});

	it("places the flat map on z = 0 so perspective doesn't shift records off their geographic coordinates, and leaves recorded depth for free views", () => {
		const placed = new Map([["toronto", { x: -79.4, y: 43.7 }]]);
		const all = modes({ mapPlacement: () => ({ places: placed }) });
		expect(all[VIEW.map].placeOf("toronto")).toEqual({ x: -79.4, y: 43.7, z: 0 });
		expect(all[VIEW.map].depthOf("toronto", 350)).toBe(0);
		expect(all[VIEW.map].offersGrouping).toBe(false);
		expect(all[VIEW.map].forces).toEqual({ grouped: false, flatten: false, labelAsZ: false });
		expect(all[VIEW.force].depthOf("toronto", 350)).toBe(350);
	});

	it("preserves Paris on its geographic spot when Toronto is held, and restores recorded depth when leaving the flat map via LayoutTween", () => {
		const places = new Map([
			["toronto", { x: -79.4, y: 43.7 }],
			["paris", { x: 2.35, y: 48.86 }],
		]);
		const all = modes({ mapPlacement: () => ({ places }) });
		const nodes: FGNode[] = [
			{ id: "toronto", name: "Toronto", type: "Place", isCluster: false, x: 100, y: 20, z: 350 },
			{ id: "paris", name: "Paris", type: "Place", isCluster: false, x: 200, y: 40, z: 120 },
		];
		const from = new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y, z: n.z }]));
		for (const n of nodes) {
			const p = all[VIEW.map].placeOf(n.id);
			if (p) Object.assign(n, p);
		}
		const tween = new LayoutTween(200, (t) => t);
		tween.begin(0, from, nodes, all[VIEW.map].placedAxes, all[VIEW.map].placesByRecord ? null : "toronto");
		tween.step(200, (id) => nodes.find((n) => n.id === id), false);
		tween.finish(nodes, () => false);
		expect(nodes.find((n) => n.id === "paris")).toMatchObject({ x: 2.35, y: 48.86, z: 0 });
		expect(nodes.find((n) => n.id === "toronto")).toMatchObject({ x: -79.4, y: 43.7, z: 0 });

		// Leaving map back to force restores each record's recorded depth via depthOf.
		const backFrom = new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y, z: n.z }]));
		for (const n of nodes) {
			n.z = all[VIEW.force].depthOf(n.id, n.id === "toronto" ? 350 : 120);
		}
		tween.begin(200, backFrom, nodes, ["x", "y", "z"], null);
		tween.step(400, (id) => nodes.find((n) => n.id === id), false);
		tween.finish(nodes, () => false);
		expect(nodes.find((n) => n.id === "toronto")?.z).toBe(350);
		expect(nodes.find((n) => n.id === "paris")?.z).toBe(120);
	});

	it("reads what a drop of a bar would set in the gantt, whose drag reschedules, and nothing for a record it doesn't date or in another view", () => {
		const day = scale.width / 10;
		const drop = all[VIEW.gantt].dropOf(node("task-1", { x: 0, y: 10, z: 0 }));
		expect(drop).toMatchObject({ zExtent: 20, start: Date.UTC(2026, 0, 10) - (10 / day) * DAY });
		expect(drop?.movedMs).toBe((drop?.start ?? 0) - Date.UTC(2026, 0, 6));
		expect(all[VIEW.gantt].dropOf(node("person"))).toBeUndefined();
		for (const v of VIEW_TYPES.filter((view) => view !== VIEW.gantt)) expect([all[v].dragReschedules, all[v].dropOf(node("task-1"))]).toEqual([false, undefined]);
	});

	it("holds a pending morph anchor until a lazy map or globe surface finishes loading, and never waits on non-spatial modes", () => {
		expect(awaitingSpatialSurface(all[VIEW.map], { mapLoaded: false, globeLoaded: false })).toBe(true);
		expect(awaitingSpatialSurface(all[VIEW.map], { mapLoaded: false, globeLoaded: true })).toBe(true);
		expect(awaitingSpatialSurface(all[VIEW.map], { mapLoaded: true, globeLoaded: false })).toBe(false);
		expect(awaitingSpatialSurface(all[VIEW.globe], { mapLoaded: false, globeLoaded: false })).toBe(true);
		expect(awaitingSpatialSurface(all[VIEW.globe], { mapLoaded: true, globeLoaded: false })).toBe(true);
		expect(awaitingSpatialSurface(all[VIEW.globe], { mapLoaded: false, globeLoaded: true })).toBe(false);
		for (const v of VIEW_TYPES.filter((view) => view !== VIEW.map && view !== VIEW.globe)) {
			expect(awaitingSpatialSurface(all[v], { mapLoaded: false, globeLoaded: false })).toBe(false);
		}
	});
});
