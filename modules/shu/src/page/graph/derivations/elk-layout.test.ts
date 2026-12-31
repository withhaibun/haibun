import { describe, expect, it } from "vitest";
import { placeByElk } from "./elk-layout.js";
import type { TElkAlgorithm, TElkLayoutInput } from "../domains/layout.js";

const NODES = [
	{ id: "a", w: 40, h: 16 },
	{ id: "b", w: 40, h: 16 },
	{ id: "c", w: 40, h: 16 },
	{ id: "d", w: 40, h: 16 },
];
const EDGES = [
	{ id: "a->b", source: "a", target: "b" },
	{ id: "a->c", source: "a", target: "c" },
	{ id: "b->d", source: "b", target: "d" },
	{ id: "c->d", source: "c", target: "d" },
];

const posOf = (input: TElkLayoutInput, places: Float64Array): Map<string, { x: number; y: number }> =>
	new Map(input.nodes.map((n, i) => [n.id, { x: places[2 * i] ?? Number.NaN, y: places[2 * i + 1] ?? Number.NaN }]));

describe("placeByElk", () => {
	it("returns an empty array for an empty graph", async () => {
		const res = await placeByElk({ kind: "elk", spacing: 1, options: {}, algorithm: "layered", direction: "DOWN", nodes: [], edges: [] });
		expect(res.places.length).toBe(0);
	});

	it("orders directed layered flows along DOWN (+y) and RIGHT (+x) and returns routed edge polylines", async () => {
		const downInput: TElkLayoutInput = { kind: "elk", spacing: 1, options: {}, algorithm: "layered", direction: "DOWN", nodes: NODES, edges: EDGES };
		const down = await placeByElk(downInput);
		const dp = posOf(downInput, down.places);
		// Three.js +y points up, so DOWN flows from higher y to lower y.
		expect(dp.get("a")?.y).toBeGreaterThan(dp.get("b")?.y ?? Number.POSITIVE_INFINITY);
		expect(dp.get("b")?.y).toBeGreaterThan(dp.get("d")?.y ?? Number.POSITIVE_INFINITY);
		expect((down.edgeRoutes?.["a->b"] ?? []).length).toBeGreaterThanOrEqual(2);

		const rightInput: TElkLayoutInput = { kind: "elk", spacing: 1, options: {}, algorithm: "layered", direction: "RIGHT", nodes: NODES, edges: EDGES };
		const right = await placeByElk(rightInput);
		const rp = posOf(rightInput, right.places);
		expect(rp.get("a")?.x).toBeLessThan(rp.get("b")?.x ?? Number.NEGATIVE_INFINITY);
		expect(rp.get("b")?.x).toBeLessThan(rp.get("d")?.x ?? Number.NEGATIVE_INFINITY);
		expect((right.edgeRoutes?.["a->b"] ?? []).length).toBeGreaterThanOrEqual(2);
	});

	it("places the target of an edge that leads to what came first before its source, and returns its route from its source", async () => {
		const input: TElkLayoutInput = {
			kind: "elk",
			spacing: 1,
			options: {},
			algorithm: "layered",
			direction: "RIGHT",
			nodes: NODES,
			edges: [{ id: "b->a", source: "b", target: "a", targetFirst: true }],
		};
		const { places, edgeRoutes } = await placeByElk(input);
		const at = posOf(input, places);
		const [a, b] = [at.get("a")?.x ?? Number.NaN, at.get("b")?.x ?? Number.NaN];
		expect(a).toBeLessThan(b);
		const route = edgeRoutes?.["b->a"] ?? [];
		expect(Math.abs((route[0]?.x ?? Number.NaN) - b), "the route starts by its source").toBeLessThan(Math.abs((route[0]?.x ?? Number.NaN) - a));
	});

	it("wraps grouped nodes into non-overlapping compound containers while routing cross-group edges", async () => {
		const input: TElkLayoutInput = {
			kind: "elk",
			spacing: 1,
			options: {},
			algorithm: "layered",
			direction: "RIGHT",
			nodes: [
				{ id: "p1", w: 40, h: 16, group: "g1" },
				{ id: "p2", w: 40, h: 16, group: "g1" },
				{ id: "q1", w: 40, h: 16, group: "g2" },
				{ id: "q2", w: 40, h: 16, group: "g2" },
			],
			edges: [
				{ id: "p1->p2", source: "p1", target: "p2" },
				{ id: "p2->q1", source: "p2", target: "q1" },
				{ id: "q1->q2", source: "q1", target: "q2" },
			],
		};
		const res = await placeByElk(input);
		const p = posOf(input, res.places);
		const g1xs = [p.get("p1")?.x ?? 0, p.get("p2")?.x ?? 0];
		const g2xs = [p.get("q1")?.x ?? 0, p.get("q2")?.x ?? 0];
		expect(Math.max(...g1xs)).toBeLessThan(Math.min(...g2xs));
		expect((res.edgeRoutes?.["p2->q1"] ?? []).length).toBeGreaterThanOrEqual(2);
	});

	it.each<TElkAlgorithm>(["stress", "radial", "mrtree", "box"])("places all nodes with finite coordinates and spread for %s", async (algorithm) => {
		const input: TElkLayoutInput = {
			kind: "elk",
			spacing: 1,
			options: {},
			algorithm,
			direction: algorithm === "mrtree" ? "DOWN" : undefined,
			nodes: NODES,
			edges: EDGES,
			rootId: "a",
		};
		const res = await placeByElk(input);
		expect(res.places.length).toBe(2 * NODES.length);
		const pts = [...posOf(input, res.places).values()];
		for (const pt of pts) {
			expect(Number.isFinite(pt.x)).toBe(true);
			expect(Number.isFinite(pt.y)).toBe(true);
		}
		const spanX = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
		const spanY = Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y));
		expect(Math.max(spanX, spanY)).toBeGreaterThan(10);
	});

	it("scales layout spread with spacing and accepts layered placement and radial compaction overrides", async () => {
		const compact = await placeByElk({
			kind: "elk",
			spacing: 0.65,
			options: { "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX" },
			algorithm: "layered",
			direction: "RIGHT",
			nodes: NODES,
			edges: EDGES,
		});
		const spacious = await placeByElk({
			kind: "elk",
			spacing: 1.5,
			options: { "elk.layered.nodePlacement.strategy": "LINEAR_SEGMENTS" },
			algorithm: "layered",
			direction: "RIGHT",
			nodes: NODES,
			edges: EDGES,
		});
		const span = (places: Float64Array): number => {
			const xs = NODES.map((_, i) => places[2 * i] ?? 0);
			return Math.max(...xs) - Math.min(...xs);
		};
		expect(span(spacious.places)).toBeGreaterThan(span(compact.places));
		const radial = await placeByElk({
			kind: "elk",
			spacing: 1,
			options: { "elk.radial.compactionStrategy": "RADIAL_COMPACTION" },
			algorithm: "radial",
			nodes: NODES,
			edges: EDGES,
			rootId: "a",
		});
		expect(radial.places.length).toBe(2 * NODES.length);
	});

	it.each<TElkAlgorithm>(["radial", "mrtree"])("places cyclic and diamond graphs without throwing on %s", async (algorithm) => {
		const cyclicEdges = [...EDGES, { id: "d->a", source: "d", target: "a" }, { id: "b->c", source: "b", target: "c" }];
		const input: TElkLayoutInput = {
			kind: "elk",
			spacing: 1,
			options: {},
			algorithm,
			direction: algorithm === "mrtree" ? "DOWN" : undefined,
			nodes: NODES,
			edges: cyclicEdges,
			rootId: "a",
		};
		const res = await placeByElk(input);
		expect(res.places.length).toBe(2 * NODES.length);
		for (const pt of posOf(input, res.places).values()) {
			expect(Number.isFinite(pt.x)).toBe(true);
			expect(Number.isFinite(pt.y)).toBe(true);
		}
	});

	it("places records whose ids are the names the layout library reserves", async () => {
		const ids = ["root", "__group__:g1", "a"];
		const input: TElkLayoutInput = {
			kind: "elk",
			spacing: 1,
			options: {},
			algorithm: "layered",
			direction: "RIGHT",
			nodes: ids.map((id) => ({ id, w: 40, h: 16, group: "g1" })),
			edges: [{ id: "e", source: "root", target: "a" }],
		};
		const res = await placeByElk(input);
		const at = posOf(input, res.places);
		expect(at.get("root")?.x).toBeLessThan(at.get("a")?.x ?? Number.NEGATIVE_INFINITY);
		expect(new Set(ids.map((id) => JSON.stringify(at.get(id)))).size).toBe(ids.length);
	});
});
