/// <reference path="../../../elk-deps.d.ts" />
/**
 * Structured graph layouts powered by ELK (`elk.bundled.js`): layered Sugiyama flows (with compound grouping,
 * crossing minimization, and orthogonal edge routing), stress majorization, radial rings, trees, and box packing.
 * Pure JS with no WASM or Node worker import, so it runs identically in the layout worker, single-file reports, and Node tests.
 */
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js";
import { LAYERED_MIN_FLOW_SPAN, type TEdgeBend, type TElkAlgorithm, type TElkEdgeInput, type TElkLayoutInput, type TElkNodeInput, type TLayoutResult } from "../domains/layout.js";

const elk = new ELK();

const GROUP_PREFIX = "__group__:";
const GROUP_PADDING_BASE = { top: 28, left: 16, bottom: 16, right: 16 } as const;
const NODE_SPACING = 24;
const LAYER_SPACING = 56;
const COMPONENT_SPACING = 48;
const STRESS_EDGE_LENGTH = 120;
const RADIAL_RADIUS = 120;

const scaled = (value: number, scale: number): string => String(Math.max(1, Math.round(value * scale)));
const groupPaddingFor = (scale: number): string =>
	`[top=${scaled(GROUP_PADDING_BASE.top, scale)},left=${scaled(GROUP_PADDING_BASE.left, scale)},bottom=${scaled(GROUP_PADDING_BASE.bottom, scale)},right=${scaled(GROUP_PADDING_BASE.right, scale)}]`;

/** Algorithms whose ELK implementations expect flat graphs rather than compound containers. */
const FLAT_ALGORITHMS: ReadonlySet<TElkAlgorithm> = new Set(["stress", "radial"]);

function rootOptionsFor(input: TElkLayoutInput, compound: boolean): Record<string, string> {
	const scale = input.spacing ?? 1;
	const options: Record<string, string> = {
		"elk.algorithm": input.algorithm,
		"elk.spacing.nodeNode": scaled(NODE_SPACING, scale),
		"elk.separateConnectedComponents": "true",
		"elk.spacing.componentComponent": scaled(COMPONENT_SPACING, scale),
	};
	if (input.direction !== undefined) options["elk.direction"] = input.direction;
	if (compound) options["elk.hierarchyHandling"] = "INCLUDE_CHILDREN";
	if (input.algorithm === "layered") {
		options["elk.layered.spacing.nodeNodeBetweenLayers"] = scaled(LAYER_SPACING, scale);
		options["elk.layered.crossingMinimization.strategy"] = "LAYER_SWEEP";
		options["elk.layered.nodePlacement.strategy"] = input.nodePlacement ?? "BRANDES_KOEPF";
		options["elk.edgeRouting"] = input.edgeRouting ?? "ORTHOGONAL";
	} else if (input.algorithm === "stress") {
		options["elk.stress.desiredEdgeLength"] = scaled(STRESS_EDGE_LENGTH, scale);
	} else if (input.algorithm === "radial") {
		options["elk.radial.radius"] = scaled(RADIAL_RADIUS, scale);
		options["elk.radial.compactionStrategy"] = input.radialCompaction ?? "WEDGE_COMPACTION";
	} else if (input.algorithm === "mrtree") {
		options["elk.mrtree.edgeRoutingMode"] = "MIDDLE_TO_MIDDLE";
		options["elk.edgeRouting"] = input.edgeRouting ?? "POLYLINE";
	} else {
		options["elk.packing.strategy"] = "EXPANSION";
	}
	return options;
}

const toElkLeaf = (n: TElkNodeInput): ElkNode => ({ id: n.id, width: Math.max(n.w, 1), height: Math.max(n.h, 1) });

/** Extract a BFS spanning forest over `edges`, starting from `rootId` when present, so tree/radial ELK algorithms never throw on cycles or diamonds. */
export function spanningForestEdges(nodes: readonly TElkNodeInput[], edges: readonly TElkEdgeInput[], rootId?: string): TElkEdgeInput[] {
	const adj = new Map<string, Array<{ neighbor: string; id: string }>>();
	for (const e of edges) {
		let src = adj.get(e.source);
		if (src === undefined) {
			src = [];
			adj.set(e.source, src);
		}
		src.push({ neighbor: e.target, id: e.id });
		let dst = adj.get(e.target);
		if (dst === undefined) {
			dst = [];
			adj.set(e.target, dst);
		}
		dst.push({ neighbor: e.source, id: e.id });
	}
	const visited = new Set<string>();
	const forest: TElkEdgeInput[] = [];
	const order: string[] = [];
	if (rootId !== undefined && nodes.some((n) => n.id === rootId)) order.push(rootId);
	for (const n of nodes) if (n.id !== rootId) order.push(n.id);
	for (const start of order) {
		if (visited.has(start)) continue;
		visited.add(start);
		const queue = [start];
		for (let q = 0; q < queue.length; q++) {
			const u = queue[q] as string;
			for (const { neighbor, id } of adj.get(u) ?? []) {
				if (visited.has(neighbor)) continue;
				visited.add(neighbor);
				forest.push({ id, source: u, target: neighbor });
				queue.push(neighbor);
			}
		}
	}
	return forest;
}

/** Build the ELK input graph, wrapping members into compound parent nodes when grouping is active on a hierarchy-aware algorithm. */
function buildElkGraph(input: TElkLayoutInput): ElkNode {
	const compound = !FLAT_ALGORITHMS.has(input.algorithm) && input.nodes.some((n) => n.group !== undefined);
	const nodeIds = new Set(input.nodes.map((n) => n.id));
	const groupOf = new Map<string, string>();
	for (const n of input.nodes) if (n.group !== undefined) groupOf.set(n.id, n.group);

	// Filter out dangling edges and self-loops; self-loops fall back to the scene's loop curve.
	const rawEdges = input.edges.filter((e) => e.source !== e.target && nodeIds.has(e.source) && nodeIds.has(e.target));
	const validEdges = input.algorithm === "radial" || input.algorithm === "mrtree" ? spanningForestEdges(input.nodes, rawEdges, input.rootId) : rawEdges;

	if (!compound) {
		const ordered = input.nodes.slice();
		if (input.algorithm === "radial" && input.rootId !== undefined) {
			const idx = ordered.findIndex((n) => n.id === input.rootId);
			if (idx > 0) {
				const [rootNode] = ordered.splice(idx, 1);
				if (rootNode !== undefined) ordered.unshift(rootNode);
			}
		}
		return {
			id: "root",
			layoutOptions: rootOptionsFor(input, false),
			children: ordered.map(toElkLeaf),
			edges: validEdges.map((e): ElkExtendedEdge => ({ id: e.id, sources: [e.source], targets: [e.target] })),
		};
	}

	const byGroup = new Map<string, TElkNodeInput[]>();
	for (const n of input.nodes) {
		const key = n.group ?? "";
		const list = byGroup.get(key);
		if (list !== undefined) list.push(n);
		else byGroup.set(key, [n]);
	}

	const groupEdges = new Map<string, ElkExtendedEdge[]>();
	const rootEdges: ElkExtendedEdge[] = [];
	for (const e of validEdges) {
		const elkEdge: ElkExtendedEdge = { id: e.id, sources: [e.source], targets: [e.target] };
		const sg = groupOf.get(e.source);
		const tg = groupOf.get(e.target);
		if (sg !== undefined && sg === tg) {
			const list = groupEdges.get(sg);
			if (list !== undefined) list.push(elkEdge);
			else groupEdges.set(sg, [elkEdge]);
		} else {
			rootEdges.push(elkEdge);
		}
	}

	const children: ElkNode[] = [];
	for (const key of [...byGroup.keys()].sort((a, b) => a.localeCompare(b))) {
		const members = byGroup.get(key) ?? [];
		if (key === "") {
			for (const m of members) children.push(toElkLeaf(m));
			continue;
		}
		const scale = input.spacing ?? 1;
		children.push({
			id: `${GROUP_PREFIX}${key}`,
			layoutOptions: {
				"elk.padding": groupPaddingFor(scale),
				"elk.spacing.nodeNode": scaled(NODE_SPACING, scale),
				"elk.algorithm": input.algorithm,
				...(input.direction !== undefined ? { "elk.direction": input.direction } : {}),
			},
			children: members.map(toElkLeaf),
			edges: groupEdges.get(key) ?? [],
		});
	}

	return { id: "root", layoutOptions: rootOptionsFor(input, true), children, edges: rootEdges };
}

/** Collect flattened node centres and edge polylines from ELK's relative coordinates. */
function collectLayout(node: ElkNode, ox: number, oy: number, leafIds: ReadonlySet<string>, centers: Map<string, TEdgeBend>, routes: Record<string, TEdgeBend[]>): void {
	const x = ox + (node.x ?? 0);
	const y = oy + (node.y ?? 0);
	if (leafIds.has(node.id)) {
		centers.set(node.id, { x: x + (node.width ?? 0) / 2, y: y + (node.height ?? 0) / 2 });
		return;
	}
	for (const edge of node.edges ?? []) {
		const section = edge.sections?.[0];
		if (section === undefined) continue;
		const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map((p) => ({ x: x + p.x, y: y + p.y }));
		if (points.length >= 2) routes[edge.id] = points;
	}
	for (const child of node.children ?? []) collectLayout(child, x, y, leafIds, centers, routes);
}

/** Run ELK over `input` and return centred coordinates in `input.nodes` order plus routed edge polylines. */
export async function placeByElk(input: TElkLayoutInput): Promise<TLayoutResult> {
	if (input.nodes.length === 0) return { places: new Float64Array(0) };
	const laid = await elk.layout(buildElkGraph(input));
	const leafIds = new Set(input.nodes.map((n) => n.id));
	const centers = new Map<string, TEdgeBend>();
	const edgeRoutes: Record<string, TEdgeBend[]> = {};
	collectLayout(laid, 0, 0, leafIds, centers, edgeRoutes);

	let minX = Number.POSITIVE_INFINITY;
	let maxX = Number.NEGATIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	for (const p of centers.values()) {
		minX = Math.min(minX, p.x);
		maxX = Math.max(maxX, p.x);
		minY = Math.min(minY, p.y);
		maxY = Math.max(maxY, p.y);
	}
	const cx = Number.isFinite(minX) ? (minX + maxX) / 2 : 0;
	const cy = Number.isFinite(minY) ? (minY + maxY) / 2 : 0;

	// Stretch shallow layered flows up to LAYERED_MIN_FLOW_SPAN so ranks clear compressed time depth.
	let scaleX = 1;
	let scaleY = 1;
	if (input.algorithm === "layered" && input.direction !== undefined && Number.isFinite(minX)) {
		if (input.direction === "DOWN") {
			const span = maxY - minY;
			if (span > 0) scaleY = Math.max(1, LAYERED_MIN_FLOW_SPAN / span);
		} else {
			const span = maxX - minX;
			if (span > 0) scaleX = Math.max(1, LAYERED_MIN_FLOW_SPAN / span);
		}
	}

	// Flip y from ELK's downward screen axis into Three.js's upward axis so DOWN flows top-to-bottom.
	const places = new Float64Array(2 * input.nodes.length);
	for (let i = 0; i < input.nodes.length; i++) {
		const n = input.nodes[i];
		const p = n === undefined ? undefined : centers.get(n.id);
		places[2 * i] = p === undefined ? 0 : (p.x - cx) * scaleX;
		places[2 * i + 1] = p === undefined ? 0 : (cy - p.y) * scaleY;
	}
	for (const [id, points] of Object.entries(edgeRoutes)) {
		edgeRoutes[id] = points.map((p) => ({ x: (p.x - cx) * scaleX, y: (cy - p.y) * scaleY }));
	}
	return { places, edgeRoutes };
}
