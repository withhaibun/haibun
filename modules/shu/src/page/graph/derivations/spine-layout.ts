/**
 * Spine graph layout (pure, GPU-free): extracts a central trunk ordered by declared sequence (`precededBy`) or heaviest
 * subtree path and radiates containment, derivation, and reply subtrees bilaterally left and right around `x = 0`, while
 * routing cross-strands cleanly to outer anchors.
 *
 * Reads general link relations (`LinkRelations`) rather than concrete domain types so actualities, proof DAGs, discourse
 * threads, and arbitrary cyclic graphs share one deterministic `O(|V| + |E|)` geometry. Coordinates follow Three.js
 * world axes (`+y` up, `-y` down), spaced using standard chip bounds (`collideRadius` and `chipTextHeight`).
 */
import { itemAt, valueAt } from "@haibun/core/lib/domains/item-at.js";
import { isReplyEdge, isSubPropertyOf, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { chipTextHeight, collideRadius, truncateLabel } from "./layout-forces.js";
import { linkKey } from "./model-hash.js";
import type { SeqEdge, SeqNode } from "./sequence-model.js";

/** Edge classifications used by RenderType link width and curvature hooks. */
export const SPINE_EDGE_ROLE = { trunk: "trunk", branch: "branch", cross: "cross" } as const;
export type TSpineEdgeRole = (typeof SPINE_EDGE_ROLE)[keyof typeof SPINE_EDGE_ROLE];
export type TSpineEdgeInfo = { role: TSpineEdgeRole; mass: number };

/** Catalog-derived predicate sets separating sequential ordering, structural containment, and secondary attachments. */
export type TSpineRelations = { orderPredicates: ReadonlySet<string>; containmentPredicates: ReadonlySet<string>; attachmentPredicates: ReadonlySet<string> };

export const DEFAULT_SPINE_RELATIONS: TSpineRelations = {
	orderPredicates: new Set([LinkRelations.PRECEDED_BY.rel]),
	containmentPredicates: new Set([LinkRelations.PART_OF.rel]),
	attachmentPredicates: new Set([LinkRelations.WAS_GENERATED_BY.rel, LinkRelations.IN_REPLY_TO.rel]),
};

/** Derives spine relation sets from catalog `edgeRels`, merging sub-properties onto the default core relations. */
export function spineRelationsFrom(edgeRels: Readonly<Record<string, string>>): TSpineRelations {
	const orderPredicates = new Set(DEFAULT_SPINE_RELATIONS.orderPredicates);
	const containmentPredicates = new Set(DEFAULT_SPINE_RELATIONS.containmentPredicates);
	const attachmentPredicates = new Set(DEFAULT_SPINE_RELATIONS.attachmentPredicates);
	for (const [edgeName, rel] of Object.entries(edgeRels)) {
		if (isSubPropertyOf(rel, LinkRelations.PRECEDED_BY.rel)) orderPredicates.add(edgeName);
		else if (isSubPropertyOf(rel, LinkRelations.PART_OF.rel)) containmentPredicates.add(edgeName);
		else if (isSubPropertyOf(rel, LinkRelations.WAS_GENERATED_BY.rel) || isReplyEdge(rel)) attachmentPredicates.add(edgeName);
	}
	return { orderPredicates, containmentPredicates, attachmentPredicates };
}

export type TSpineModel = { positions: Map<string, { x: number; y: number }>; trunkIds: string[]; branchSides: Map<string, -1 | 1>; edgeRoles: Map<string, TSpineEdgeInfo> };

const LEFT = -1 as const;
const RIGHT = 1 as const;
type Side = typeof LEFT | typeof RIGHT;

const SPINE_SWAY_X = 12;
const SPINE_SWAY_FREQ = 0.55;
const SPINE_STEP_GAP_Y = 10;
const SPINE_COMPONENT_GAP = 32;
const SPINE_BRANCH_GAP_X = 14;
const SPINE_BRANCH_GAP_Y = 8;
const SPINE_ANCHOR_GAP_X = 24;
const SPINE_ISOLATED_GAP_X = 28;
const SPINE_MAX_ENVELOPE_LAG = 84;
const SPINE_MAX_UNFOLD_DEPTH = 3;

const TRUNK_LINK_WIDTH = 2.2;
const BRANCH_MIN_WIDTH = 0.45;
const BRANCH_MAX_WIDTH = 1.6;
const BRANCH_LOG_SCALE = 0.35;
const CROSS_LINK_WIDTH = 0.3;

const TRUNK_LINK_CURVATURE = 0.06;
const BRANCH_LINK_CURVATURE = 0.18;
const CROSS_LINK_CURVATURE = 0.32;

const CHILDREN_ERR = "spine tree children";
const SCC_ERR = "spine tarjan scc";

/** Link width for a spine-classified edge, scaling branch filaments smoothly with subtree mass. */
export function spineLinkWidth(info: TSpineEdgeInfo | undefined): number {
	if (info?.role === SPINE_EDGE_ROLE.trunk) return TRUNK_LINK_WIDTH;
	if (info?.role === SPINE_EDGE_ROLE.branch) {
		return Math.min(BRANCH_MAX_WIDTH, Math.max(BRANCH_MIN_WIDTH, BRANCH_MIN_WIDTH + BRANCH_LOG_SCALE * Math.log2(1 + info.mass)));
	}
	return CROSS_LINK_WIDTH;
}

/** Link curvature for a spine-classified edge: tight along the trunk, gentler on branches, wider across cross-strands. */
export function spineLinkCurvature(info: TSpineEdgeInfo | undefined): number {
	if (info?.role === SPINE_EDGE_ROLE.trunk) return TRUNK_LINK_CURVATURE;
	if (info?.role === SPINE_EDGE_ROLE.branch) return BRANCH_LINK_CURVATURE;
	return CROSS_LINK_CURVATURE;
}

const finiteTimeOf = (t: number | undefined): number => (typeof t === "number" && Number.isFinite(t) ? t : Number.POSITIVE_INFINITY);

const compareNodes = (a: SeqNode, b: SeqNode): number => finiteTimeOf(a.__t) - finiteTimeOf(b.__t) || a.id.localeCompare(b.id);

const chipHalfWidth = (n: SeqNode): number => collideRadius({ name: truncateLabel(n.displayLabel ?? n.id) });

type CandidateParent = { parentId: string; isContainment: boolean; key: string };

type TreeForest = { roots: string[]; parentOf: Map<string, string>; childrenOf: Map<string, string[]>; treeEdgeKeys: Set<string>; edgeKeyOfTree: Map<string, string> };

/** Strongly connected components (Tarjan) over candidate parent pointers `child -> parent`. */
function stronglyConnectedComponents(ids: readonly string[], candidates: ReadonlyMap<string, CandidateParent[]>): { compOf: Map<string, number>; components: string[][] } {
	let index = 0;
	const indices = new Map<string, number>();
	const lowlink = new Map<string, number>();
	const onStack = new Set<string>();
	const stack: string[] = [];
	const compOf = new Map<string, number>();
	const components: string[][] = [];

	const strongConnect = (v: string): void => {
		const vIdx = index++;
		indices.set(v, vIdx);
		lowlink.set(v, vIdx);
		stack.push(v);
		onStack.add(v);

		for (const edge of valueAt(candidates, v, CHILDREN_ERR)) {
			const w = edge.parentId;
			if (!indices.has(w)) {
				strongConnect(w);
				lowlink.set(v, Math.min(valueAt(lowlink, v, SCC_ERR), valueAt(lowlink, w, SCC_ERR)));
			} else if (onStack.has(w)) {
				lowlink.set(v, Math.min(valueAt(lowlink, v, SCC_ERR), valueAt(indices, w, SCC_ERR)));
			}
		}

		if (valueAt(lowlink, v, SCC_ERR) === valueAt(indices, v, SCC_ERR)) {
			const cid = components.length;
			const comp: string[] = [];
			while (stack.length > 0) {
				const w = stack.pop();
				if (w === undefined) break;
				onStack.delete(w);
				compOf.set(w, cid);
				comp.push(w);
				if (w === v) break;
			}
			components.push(comp);
		}
	};

	for (const id of ids) if (!indices.has(id)) strongConnect(id);
	return { compOf, components };
}

/** Builds an acyclic spanning forest from hierarchical candidate parent edges using Tarjan SCC + intra-SCC BFS. */
function buildSpanningForest(nodeById: ReadonlyMap<string, SeqNode>, orderedIds: readonly string[], edges: readonly SeqEdge[], relations: TSpineRelations): TreeForest {
	const candidates = new Map<string, CandidateParent[]>(orderedIds.map((id) => [id, []]));
	for (const e of edges) {
		if (e.from === e.to || !nodeById.has(e.from) || !nodeById.has(e.to)) continue;
		const isContainment = relations.containmentPredicates.has(e.predicate);
		if (!isContainment && !relations.attachmentPredicates.has(e.predicate)) continue;
		valueAt(candidates, e.from, CHILDREN_ERR).push({ parentId: e.to, isContainment, key: linkKey({ source: e.from, target: e.to, predicate: e.predicate }) });
	}
	const nodeOf = (id: string): SeqNode => valueAt(nodeById, id, CHILDREN_ERR);
	const byIdOrder = (id: string): SeqNode => nodeOf(id);
	const sortCandidates = (list: CandidateParent[]): CandidateParent[] =>
		[...list].sort((a, b) => Number(b.isContainment) - Number(a.isContainment) || compareNodes(byIdOrder(a.parentId), byIdOrder(b.parentId)));

	const { compOf, components } = stronglyConnectedComponents(orderedIds, candidates);
	const parentOf = new Map<string, string>();
	const edgeKeyOfTree = new Map<string, string>();
	const treeEdgeKeys = new Set<string>();

	for (const comp of components) {
		const cid = valueAt(compOf, itemAt(comp, 0), SCC_ERR);
		const exitSeeds: string[] = [];
		const inCompReversed = new Map<string, Array<{ childId: string; key: string; isContainment: boolean }>>();

		for (const u of comp) {
			const sorted = sortCandidates(valueAt(candidates, u, CHILDREN_ERR));
			const external = sorted.find((c) => valueAt(compOf, c.parentId, SCC_ERR) !== cid);
			if (external !== undefined) {
				parentOf.set(u, external.parentId);
				edgeKeyOfTree.set(u, external.key);
				treeEdgeKeys.add(external.key);
				exitSeeds.push(u);
			}
			for (const c of sorted) {
				if (valueAt(compOf, c.parentId, SCC_ERR) !== cid) continue;
				const held = inCompReversed.get(c.parentId);
				const list = held === undefined ? [] : held;
				list.push({ childId: u, key: c.key, isContainment: c.isContainment });
				inCompReversed.set(c.parentId, list);
			}
		}

		// Multi-node SCCs route internal nodes toward exit anchors (or one deterministic anchor for sink SCCs) via reversed BFS.
		if (comp.length > 1) {
			const visited = new Set<string>(exitSeeds);
			const seeds =
				exitSeeds.length > 0
					? [...exitSeeds].sort((a, b) => compareNodes(nodeOf(a), nodeOf(b)))
					: [
							itemAt(
								[...comp].sort((a, b) => compareNodes(nodeOf(a), nodeOf(b))),
								0,
							),
						];
			for (const s of seeds) visited.add(s);
			const queue = [...seeds];
			let head = 0;
			while (head < queue.length) {
				const u = itemAt(queue, head++);
				const rev = inCompReversed.get(u);
				const incoming = rev === undefined ? [] : [...rev].sort((a, b) => Number(b.isContainment) - Number(a.isContainment) || compareNodes(nodeOf(a.childId), nodeOf(b.childId)));
				for (const item of incoming) {
					if (visited.has(item.childId)) continue;
					visited.add(item.childId);
					parentOf.set(item.childId, u);
					edgeKeyOfTree.set(item.childId, item.key);
					treeEdgeKeys.add(item.key);
					queue.push(item.childId);
				}
			}
		}
	}

	const childrenOf = new Map<string, string[]>(orderedIds.map((id) => [id, []]));
	const roots: string[] = [];
	for (const id of orderedIds) {
		const p = parentOf.get(id);
		if (p === undefined) roots.push(id);
		else valueAt(childrenOf, p, CHILDREN_ERR).push(id);
	}
	return { roots, parentOf, childrenOf, treeEdgeKeys, edgeKeyOfTree };
}

/** Deterministic Kahn sort over `orderPredicates` among a subset of nodes (breaking ties and order cycles by `compareNodes`). */
function orderSubset(subset: readonly string[], predToSucc: ReadonlyMap<string, Set<string>>, nodeById: ReadonlyMap<string, SeqNode>): string[] {
	if (subset.length <= 1) return [...subset];
	const set = new Set(subset);
	const inDegree = new Map<string, number>(subset.map((id) => [id, 0]));
	for (const u of subset) {
		const succs = predToSucc.get(u);
		if (succs !== undefined) {
			for (const v of succs) {
				if (set.has(v)) inDegree.set(v, valueAt(inDegree, v, CHILDREN_ERR) + 1);
			}
		}
	}
	const cmpId = (a: string, b: string) => compareNodes(valueAt(nodeById, a, CHILDREN_ERR), valueAt(nodeById, b, CHILDREN_ERR));
	const ready = subset.filter((id) => valueAt(inDegree, id, CHILDREN_ERR) === 0).sort(cmpId);
	const out: string[] = [];
	const placed = new Set<string>();

	const pushRemainingCycles = (): void => {
		const rest = subset.filter((id) => !placed.has(id)).sort(cmpId);
		for (const id of rest) {
			placed.add(id);
			out.push(id);
		}
	};

	while (ready.length > 0) {
		const u = ready.shift();
		if (u === undefined) break;
		if (placed.has(u)) continue;
		placed.add(u);
		out.push(u);
		const succs = predToSucc.get(u);
		if (succs !== undefined) {
			for (const v of succs) {
				if (!set.has(v) || placed.has(v)) continue;
				const nextDeg = valueAt(inDegree, v, CHILDREN_ERR) - 1;
				inDegree.set(v, nextDeg);
				if (nextDeg === 0) ready.push(v);
			}
		}
		ready.sort(cmpId);
	}
	if (out.length < subset.length) pushRemainingCycles();
	return out;
}

type SpineExtraction = { components: string[][]; trunkSet: Set<string>; branchRootsByTrunk: Map<string, string[]> };

/** Determines which ordered container bands unfold onto the trunk when `orderPredicates` edges exist. */
function orderedSpineForComponent(rootId: string, forest: TreeForest, nodeById: ReadonlyMap<string, SeqNode>, edges: readonly SeqEdge[], relations: TSpineRelations): string[] {
	const containmentPairs = new Set<string>();
	for (const e of edges) {
		if (relations.containmentPredicates.has(e.predicate)) containmentPairs.add(`${e.from}->${e.to}`);
	}
	const isSameTypeChild = (parentId: string, childId: string): boolean => {
		const p = valueAt(nodeById, parentId, CHILDREN_ERR);
		const c = valueAt(nodeById, childId, CHILDREN_ERR);
		return p.type === c.type && forest.parentOf.get(childId) === parentId && containmentPairs.has(`${childId}->${parentId}`);
	};
	const sameTypeChildrenOf = (id: string): string[] => valueAt(forest.childrenOf, id, CHILDREN_ERR).filter((c) => isSameTypeChild(id, c));
	const hasCrossAttachment = (id: string): boolean => {
		const node = valueAt(nodeById, id, CHILDREN_ERR);
		return valueAt(forest.childrenOf, id, CHILDREN_ERR).some((c) => valueAt(nodeById, c, CHILDREN_ERR).type !== node.type);
	};

	let frontier = [rootId];
	let maxTrunkDepth = 0;
	for (let depth = 0; depth < SPINE_MAX_UNFOLD_DEPTH && frontier.length > 0; depth++) {
		const withSub = frontier.filter((id) => sameTypeChildrenOf(id).length > 0).length;
		const withAttach = frontier.filter((id) => hasCrossAttachment(id)).length;
		if (withSub * 2 < frontier.length || (depth >= 1 && withAttach > 0)) break;
		maxTrunkDepth = depth + 1;
		frontier = frontier.flatMap((id) => sameTypeChildrenOf(id));
	}

	const collected: string[] = [];
	const walk = (id: string, depth: number): void => {
		collected.push(id);
		if (depth >= maxTrunkDepth) return;
		for (const childId of sameTypeChildrenOf(id)) walk(childId, depth + 1);
	};
	walk(rootId, 0);
	return collected;
}

/** Heavy-path spine when sequential order edges are absent: descends greedily into the largest-mass child. */
function heavyPathForComponent(rootId: string, forest: TreeForest, mass: ReadonlyMap<string, number>, nodeById: ReadonlyMap<string, SeqNode>): string[] {
	const trunk: string[] = [rootId];
	let curr = rootId;
	while (true) {
		const children = valueAt(forest.childrenOf, curr, CHILDREN_ERR);
		if (children.length === 0) break;
		const sorted = [...children].sort(
			(a, b) => valueAt(mass, b, CHILDREN_ERR) - valueAt(mass, a, CHILDREN_ERR) || compareNodes(valueAt(nodeById, a, CHILDREN_ERR), valueAt(nodeById, b, CHILDREN_ERR)),
		);
		const heaviest = sorted.at(0);
		if (heaviest === undefined) break;
		trunk.push(heaviest);
		curr = heaviest;
	}
	return trunk;
}

function extractSpines(
	forest: TreeForest,
	orderedComponentRoots: readonly string[],
	mass: ReadonlyMap<string, number>,
	nodeById: ReadonlyMap<string, SeqNode>,
	edges: readonly SeqEdge[],
	relations: TSpineRelations,
	hasOrderEdges: boolean,
): SpineExtraction {
	const components: string[][] = [];
	const trunkSet = new Set<string>();
	for (const rootId of orderedComponentRoots) {
		const seq = hasOrderEdges ? orderedSpineForComponent(rootId, forest, nodeById, edges, relations) : heavyPathForComponent(rootId, forest, mass, nodeById);
		components.push(seq);
		for (const id of seq) trunkSet.add(id);
	}
	const branchRootsByTrunk = new Map<string, string[]>();
	for (const id of trunkSet) {
		const branches = valueAt(forest.childrenOf, id, CHILDREN_ERR).filter((c) => !trunkSet.has(c));
		if (branches.length > 0) branchRootsByTrunk.set(id, branches);
	}
	return { components, trunkSet, branchRootsByTrunk };
}

/** Computes a balanced vertical span in world units for each branch subtree so sibling bands never collide. */
function measureBranchSpans(nodes: ReadonlyArray<SeqNode>, forest: TreeForest, chipH: number): Map<string, number> {
	const spans = new Map<string, number>();
	const measure = (id: string): number => {
		const held = spans.get(id);
		if (held !== undefined) return held;
		const children = valueAt(forest.childrenOf, id, CHILDREN_ERR);
		if (children.length === 0) {
			spans.set(id, chipH);
			return chipH;
		}
		const sum = children.reduce((acc, c) => acc + measure(c), 0) + (children.length - 1) * SPINE_BRANCH_GAP_Y;
		const val = Math.max(chipH, sum);
		spans.set(id, val);
		return val;
	};
	for (const n of nodes) measure(n.id);
	return spans;
}

/** Places a branch subtree recursively inside `[bandTop, bandTop - subtreeSpan]` along `side`. */
function placeBranchSubtree(
	id: string,
	parentX: number,
	bandTop: number,
	side: Side,
	ctx: {
		parentHalfW: number;
		nodeById: ReadonlyMap<string, SeqNode>;
		forest: TreeForest;
		spans: ReadonlyMap<string, number>;
		chipH: number;
		positions: Map<string, { x: number; y: number }>;
		branchSides: Map<string, Side>;
	},
): number {
	const { parentHalfW, nodeById, forest, spans, chipH, positions, branchSides } = ctx;
	const node = valueAt(nodeById, id, CHILDREN_ERR);
	const hw = chipHalfWidth(node);
	const x = parentX + side * (parentHalfW + hw + SPINE_BRANCH_GAP_X);
	const span = valueAt(spans, id, CHILDREN_ERR);
	// Positioning the parent just above its band midpoint creates a subtle downward fan to child filaments while keeping every chip inside `[bandTop, bandTop - span]`.
	const y = bandTop - chipH / 2 - 0.35 * (span - chipH);
	positions.set(id, { x, y });
	branchSides.set(id, side);

	let childTop = bandTop;
	for (const childId of valueAt(forest.childrenOf, id, CHILDREN_ERR)) {
		const childSpan = valueAt(spans, childId, CHILDREN_ERR);
		placeBranchSubtree(childId, x, childTop, side, { ...ctx, parentHalfW: hw });
		childTop -= childSpan + SPINE_BRANCH_GAP_Y;
	}
	return bandTop - span;
}

/** Places disconnected or cross-edge-only nodes outside the branch horizontal envelope without overlap. */
function placeMarginNodes(
	anchors: readonly SeqNode[],
	isolated: readonly SeqNode[],
	edges: readonly SeqEdge[],
	nodeById: ReadonlyMap<string, SeqNode>,
	positions: Map<string, { x: number; y: number }>,
	chipH: number,
): void {
	let minLeftEdge = 0;
	let maxRightEdge = 0;
	for (const [id, p] of positions) {
		const hw = chipHalfWidth(valueAt(nodeById, id, CHILDREN_ERR));
		minLeftEdge = Math.min(minLeftEdge, p.x - hw);
		maxRightEdge = Math.max(maxRightEdge, p.x + hw);
	}

	const idealY = (id: string): number => {
		const ys: number[] = [];
		for (const e of edges) {
			if (e.from === id) {
				const p = positions.get(e.to);
				if (p !== undefined) ys.push(p.y);
			} else if (e.to === id) {
				const p = positions.get(e.from);
				if (p !== undefined) ys.push(p.y);
			}
		}
		return ys.length === 0 ? 0 : ys.reduce((s, v) => s + v, 0) / ys.length;
	};

	const anchorRows = anchors.map((node) => ({ node, y: idealY(node.id) })).sort((a, b) => b.y - a.y || compareNodes(a.node, b.node));
	const lastSideY: Record<Side, number> = { [LEFT]: Number.POSITIVE_INFINITY, [RIGHT]: Number.POSITIVE_INFINITY };
	const rowGap = chipH + SPINE_BRANCH_GAP_Y;
	for (const [idx, item] of anchorRows.entries()) {
		const side: Side = idx % 2 === 0 ? RIGHT : LEFT;
		const hw = chipHalfWidth(item.node);
		const x = side === RIGHT ? maxRightEdge + hw + SPINE_ANCHOR_GAP_X : minLeftEdge - hw - SPINE_ANCHOR_GAP_X;
		const maxAvailableY = lastSideY[side] - rowGap;
		const y = Number.isFinite(lastSideY[side]) ? Math.min(item.y, maxAvailableY) : item.y;
		lastSideY[side] = y;
		positions.set(item.node.id, { x, y });
	}

	let outerRight = maxRightEdge;
	for (const [id, p] of positions) outerRight = Math.max(outerRight, p.x + chipHalfWidth(valueAt(nodeById, id, CHILDREN_ERR)));
	const sortedIsolated = [...isolated].sort(compareNodes);
	const totalIsoH = sortedIsolated.length > 0 ? (sortedIsolated.length - 1) * rowGap : 0;
	let isoY = totalIsoH / 2;
	for (const node of sortedIsolated) {
		const x = outerRight + chipHalfWidth(node) + SPINE_ISOLATED_GAP_X;
		positions.set(node.id, { x, y: isoY });
		isoY -= rowGap;
	}
}

/**
 * Computes deterministic `{ x, y }` placements, trunk sequence, branch sides, and per-link structural roles for `nodes` and `edges`.
 */
export function spineLayout(nodes: ReadonlyArray<SeqNode>, edges: ReadonlyArray<SeqEdge>, relations: TSpineRelations): TSpineModel {
	if (nodes.length === 0) return { positions: new Map(), trunkIds: [], branchSides: new Map(), edgeRoles: new Map() };
	const nodeById = new Map(nodes.map((n) => [n.id, n] as const));
	const sortedNodes = [...nodes].sort(compareNodes);
	const orderedIds = sortedNodes.map((n) => n.id);
	const validEdges = edges.filter((e) => e.from !== e.to && nodeById.has(e.from) && nodeById.has(e.to));

	// `succ -[precededBy]-> pred` means `pred` comes before `succ`.
	const predToSucc = new Map<string, Set<string>>();
	let hasOrderEdges = false;
	const linkedNodeIds = new Set<string>();
	const hierarchyNodeIds = new Set<string>();
	for (const e of validEdges) {
		linkedNodeIds.add(e.from);
		linkedNodeIds.add(e.to);
		if (relations.orderPredicates.has(e.predicate)) {
			hasOrderEdges = true;
			const held = predToSucc.get(e.to);
			const set = held === undefined ? new Set<string>() : held;
			set.add(e.from);
			predToSucc.set(e.to, set);
		}
		if (relations.containmentPredicates.has(e.predicate) || relations.attachmentPredicates.has(e.predicate)) {
			hierarchyNodeIds.add(e.from);
			hierarchyNodeIds.add(e.to);
		}
	}

	const forest = buildSpanningForest(nodeById, orderedIds, validEdges, relations);
	for (const rootId of forest.roots) {
		const children = valueAt(forest.childrenOf, rootId, CHILDREN_ERR);
		forest.childrenOf.set(rootId, orderSubset(children, predToSucc, nodeById));
	}
	for (const id of orderedIds) {
		if (!forest.roots.includes(id)) {
			const children = valueAt(forest.childrenOf, id, CHILDREN_ERR);
			if (children.length > 1) forest.childrenOf.set(id, orderSubset(children, predToSucc, nodeById));
		}
	}

	const mass = new Map<string, number>();
	const computeMass = (id: string): number => {
		const held = mass.get(id);
		if (held !== undefined) return held;
		const total = 1 + valueAt(forest.childrenOf, id, CHILDREN_ERR).reduce((acc, c) => acc + computeMass(c), 0);
		mass.set(id, total);
		return total;
	};
	for (const id of orderedIds) computeMass(id);

	// Nodes participating only in cross edges are placed as anchors; zero-edge nodes stay in the outer margin rather than crowding the trunk.
	const componentRoots = orderSubset(
		forest.roots.filter(
			(id) => hierarchyNodeIds.has(id) || predToSucc.has(id) || validEdges.some((e) => relations.orderPredicates.has(e.predicate) && (e.from === id || e.to === id)),
		),
		predToSucc,
		nodeById,
	);
	const extraction = extractSpines(forest, componentRoots, mass, nodeById, validEdges, relations, hasOrderEdges);
	const chipH = 2 * chipTextHeight({});
	const branchSpans = measureBranchSpans(sortedNodes, forest, chipH);

	const positions = new Map<string, { x: number; y: number }>();
	const branchSides = new Map<string, Side>();
	const trunkIds: string[] = [];

	let cursorY = 0;
	let leftBottomY = Number.POSITIVE_INFINITY;
	let rightBottomY = Number.POSITIVE_INFINITY;
	let stepIndex = 0;

	for (const [compIdx, componentSpine] of extraction.components.entries()) {
		const prevSpine = compIdx > 0 ? itemAt(extraction.components, compIdx - 1) : undefined;
		const continuesOrder = prevSpine !== undefined && componentSpine.some((id) => prevSpine.some((prevId) => predToSucc.get(prevId)?.has(id) === true));
		if (compIdx > 0 && !continuesOrder) cursorY -= SPINE_COMPONENT_GAP;
		for (const id of componentSpine) {
			const node = valueAt(nodeById, id, CHILDREN_ERR);
			const x = SPINE_SWAY_X * Math.sin(stepIndex * SPINE_SWAY_FREQ);
			positions.set(id, { x, y: cursorY });
			trunkIds.push(id);
			stepIndex++;

			const heldBranches = extraction.branchRootsByTrunk.get(id);
			const hw = chipHalfWidth(node);
			if (heldBranches !== undefined) {
				for (const branchId of heldBranches) {
					const side: Side = leftBottomY >= rightBottomY ? LEFT : RIGHT;
					const currentSideBottom = side === LEFT ? leftBottomY : rightBottomY;
					const branchTop = Math.min(cursorY + chipH / 2, currentSideBottom - SPINE_BRANCH_GAP_Y);
					const nextBottom = placeBranchSubtree(branchId, x, branchTop, side, { parentHalfW: hw, nodeById, forest, spans: branchSpans, chipH, positions, branchSides });
					if (side === LEFT) leftBottomY = nextBottom;
					else rightBottomY = nextBottom;
				}
			}

			const highestEnvelope = Math.max(leftBottomY, rightBottomY);
			const nextByStep = cursorY - (chipH + SPINE_STEP_GAP_Y);
			cursorY = Number.isFinite(highestEnvelope) ? Math.min(nextByStep, highestEnvelope + SPINE_MAX_ENVELOPE_LAG) : nextByStep;
		}
	}

	const crossAnchors = sortedNodes.filter((n) => !positions.has(n.id) && linkedNodeIds.has(n.id));
	const isolated = sortedNodes.filter((n) => !positions.has(n.id) && !linkedNodeIds.has(n.id));
	placeMarginNodes(crossAnchors, isolated, validEdges, nodeById, positions, chipH);

	// Centre the entire layout vertically around `y = 0` so FRAME.fit opens symmetrically on the trunk.
	if (positions.size > 0) {
		let minY = Number.POSITIVE_INFINITY;
		let maxY = Number.NEGATIVE_INFINITY;
		for (const p of positions.values()) {
			minY = Math.min(minY, p.y);
			maxY = Math.max(maxY, p.y);
		}
		const shiftY = (minY + maxY) / 2;
		for (const [id, p] of positions) positions.set(id, { x: p.x, y: p.y - shiftY });
	}

	const edgeRoles = new Map<string, TSpineEdgeInfo>();
	for (const e of validEdges) {
		const k = linkKey({ source: e.from, target: e.to, predicate: e.predicate });
		const isTrunk = extraction.trunkSet.has(e.from) && extraction.trunkSet.has(e.to) && (relations.orderPredicates.has(e.predicate) || forest.treeEdgeKeys.has(k));
		if (isTrunk) {
			edgeRoles.set(k, { role: SPINE_EDGE_ROLE.trunk, mass: Math.max(valueAt(mass, e.from, CHILDREN_ERR), valueAt(mass, e.to, CHILDREN_ERR)) });
		} else if (forest.treeEdgeKeys.has(k)) {
			edgeRoles.set(k, { role: SPINE_EDGE_ROLE.branch, mass: valueAt(mass, e.from, CHILDREN_ERR) });
		} else {
			edgeRoles.set(k, { role: SPINE_EDGE_ROLE.cross, mass: 1 });
		}
	}

	return { positions, trunkIds, branchSides, edgeRoles };
}
