/// <reference path="../../../elk-deps.d.ts" />
/**
 * Structured graph layouts powered by ELK (`elk.bundled.js`): layered Sugiyama flows (with compound grouping,
 * crossing minimization, and orthogonal edge routing), stress majorization, radial rings, trees, and box packing.
 * Pure JS with no WASM or Node worker import, so it runs identically in the layout worker, single-file reports, and Node tests.
 */
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js";
import { breadthFirst } from "./connected-component.js";
import { LAYERED_MIN_FLOW_SPAN, type TEdgeBend, type TElkAlgorithm, type TElkEdgeInput, type TElkLayoutInput, type TElkNodeInput, type TLayoutResult } from "../domains/layout.js";

const elk = new ELK();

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
	const scale = input.spacing;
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
		options["elk.edgeRouting"] = "ORTHOGONAL";
	} else if (input.algorithm === "stress") {
		options["elk.stress.desiredEdgeLength"] = scaled(STRESS_EDGE_LENGTH, scale);
	} else if (input.algorithm === "radial") {
		options["elk.radial.radius"] = scaled(RADIAL_RADIUS, scale);
	} else if (input.algorithm === "mrtree") {
		options["elk.mrtree.edgeRoutingMode"] = "MIDDLE_TO_MIDDLE";
		options["elk.edgeRouting"] = "POLYLINE";
	} else {
		options["elk.packing.strategy"] = "EXPANSION";
	}
	return { ...options, ...input.options };
}

/** Extract a BFS spanning forest over `edges`, starting from `rootId` when present and then from the nodes no edge leads to, so tree/radial ELK algorithms never throw on cycles or diamonds. */
export function spanningForestEdges(nodes: readonly TElkNodeInput[], edges: readonly TElkEdgeInput[], rootId?: string): TElkEdgeInput[] {
	const ledTo = new Set(edges.map(({ target }) => target));
	const rank = (id: string): number => (id === rootId ? 0 : ledTo.has(id) ? 2 : 1);
	const roots = nodes.map((n) => n.id).sort((a, b) => rank(a) - rank(b));
	return breadthFirst(roots, edges).tree.map(({ from, to, edge }) => ({ id: edge.id, source: from, target: to }));
}

/** The graph given to ELK, which names each node, edge and group by its index, so no id of a record is read as a name of ELK's own. */
type TElkGraph = { graph: ElkNode; nodeNames: ReadonlyMap<string, string>; edges: ReadonlyMap<string, TElkEdgeInput> };

/** Build the ELK input graph, wrapping members into compound parent nodes when grouping is active on a hierarchy-aware algorithm. */
function buildElkGraph(input: TElkLayoutInput): TElkGraph {
	const compound = !FLAT_ALGORITHMS.has(input.algorithm) && input.nodes.some((n) => n.group !== undefined);
	const nodeNames = new Map(input.nodes.map((n, i) => [n.id, `n${i}`]));
	const nameOf = (id: string): string => nodeNames.get(id) as string;
	const groupOf = new Map(input.nodes.flatMap((n) => (n.group === undefined ? [] : [[n.id, n.group] as const])));

	// Filter out dangling edges and self-loops; self-loops fall back to the scene's loop curve.
	const rawEdges = input.edges.filter((e) => e.source !== e.target && nodeNames.has(e.source) && nodeNames.has(e.target));
	// ELK lays an edge out from its source to its target, so an edge whose target comes first is given to it from that end.
	const inOrder = rawEdges.map((e) => (e.targetFirst === true ? { id: e.id, source: e.target, target: e.source } : e));
	// A tree with a direction starts at what comes first, whichever node is marked. A radial layout is drawn about the marked node.
	const validEdges =
		input.algorithm === "radial" ? spanningForestEdges(input.nodes, inOrder, input.rootId) : input.algorithm === "mrtree" ? spanningForestEdges(input.nodes, inOrder) : inOrder;
	const edges = new Map(validEdges.map((e, i) => [`e${i}`, e]));
	const elkEdges = validEdges.map((e, i): ElkExtendedEdge => ({ id: `e${i}`, sources: [nameOf(e.source)], targets: [nameOf(e.target)] }));
	const toElkLeaf = (n: TElkNodeInput): ElkNode => ({ id: nameOf(n.id), width: Math.max(n.w, 1), height: Math.max(n.h, 1) });
	const root = (children: ElkNode[], drawn: ElkExtendedEdge[]): TElkGraph => ({
		graph: { id: "root", layoutOptions: rootOptionsFor(input, compound), children, edges: drawn },
		nodeNames,
		edges,
	});

	if (!compound) {
		const rootFirst = input.algorithm === "radial" ? [...input.nodes].sort((a, b) => Number(b.id === input.rootId) - Number(a.id === input.rootId)) : input.nodes;
		return root(rootFirst.map(toElkLeaf), elkEdges);
	}

	const groupEdges = new Map<string, ElkExtendedEdge[]>();
	const rootEdges: ElkExtendedEdge[] = [];
	for (const [i, e] of validEdges.entries()) {
		const sg = groupOf.get(e.source);
		const within = sg !== undefined && sg === groupOf.get(e.target) ? sg : undefined;
		const list = within === undefined ? rootEdges : (groupEdges.get(within) ?? []);
		if (within !== undefined) groupEdges.set(within, list);
		list.push(elkEdges[i] as ElkExtendedEdge);
	}

	const children: ElkNode[] = input.nodes.filter((n) => !groupOf.has(n.id)).map(toElkLeaf);
	const keys = [...new Set(groupOf.values())].sort((a, b) => a.localeCompare(b));
	for (const [j, key] of keys.entries()) {
		children.push({
			id: `g${j}`,
			layoutOptions: {
				"elk.padding": groupPaddingFor(input.spacing),
				"elk.spacing.nodeNode": scaled(NODE_SPACING, input.spacing),
				"elk.algorithm": input.algorithm,
				...(input.direction !== undefined ? { "elk.direction": input.direction } : {}),
			},
			children: input.nodes.filter((n) => groupOf.get(n.id) === key).map(toElkLeaf),
			edges: groupEdges.get(key) ?? [],
		});
	}

	return root(children, rootEdges);
}

/** Collect flattened node centres and edge polylines from ELK's relative coordinates, by ELK's names. */
function collectLayout(node: ElkNode, ox: number, oy: number, leaves: ReadonlySet<string>, centers: Map<string, TEdgeBend>, routes: Map<string, TEdgeBend[]>): void {
	const x = ox + (node.x ?? 0);
	const y = oy + (node.y ?? 0);
	if (leaves.has(node.id)) {
		if (node.x === undefined || node.y === undefined) return;
		centers.set(node.id, { x: x + (node.width ?? 0) / 2, y: y + (node.height ?? 0) / 2 });
		return;
	}
	for (const edge of node.edges ?? []) {
		const section = edge.sections?.[0];
		if (section === undefined) continue;
		const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map((p) => ({ x: x + p.x, y: y + p.y }));
		if (points.length >= 2) routes.set(edge.id, points);
	}
	for (const child of node.children ?? []) collectLayout(child, x, y, leaves, centers, routes);
}

/** Run ELK over `input` and return centred coordinates in `input.nodes` order plus routed edge polylines. */
export async function placeByElk(input: TElkLayoutInput): Promise<TLayoutResult> {
	if (input.nodes.length === 0) return { places: new Float64Array(0) };
	const { graph, nodeNames, edges } = buildElkGraph(input);
	const centers = new Map<string, TEdgeBend>();
	const routes = new Map<string, TEdgeBend[]>();
	collectLayout(await elk.layout(graph), 0, 0, new Set(nodeNames.values()), centers, routes);
	const sourceOf = new Map(input.edges.map(({ id, source }) => [id, source]));
	// Each route runs from its edge's source, whichever end ELK was given it from.
	const edgeRoutes: Record<string, TEdgeBend[]> = Object.fromEntries(
		[...routes].map(([name, points]) => {
			const { id, source } = edges.get(name) as TElkEdgeInput;
			return [id, source === sourceOf.get(id) ? points : [...points].reverse()];
		}),
	);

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
	for (const [i, { id }] of input.nodes.entries()) {
		const centre = centers.get(nodeNames.get(id) as string);
		if (centre === undefined) throw new Error(`the ${input.algorithm} layout returned no place for node ${id}`);
		places[2 * i] = (centre.x - cx) * scaleX;
		places[2 * i + 1] = (cy - centre.y) * scaleY;
	}
	for (const [id, points] of Object.entries(edgeRoutes)) {
		edgeRoutes[id] = points.map((p) => ({ x: (p.x - cx) * scaleX, y: (cy - p.y) * scaleY }));
	}
	return { places, edgeRoutes };
}
