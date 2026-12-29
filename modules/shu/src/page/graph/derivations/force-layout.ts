/**
 * What the force layout is given for a graph: the numbers of each node and each link, from the constants beside it in ./layout-forces.ts, the groups and
 * the lanes. The scene states them for each feed, so the anchors and the lane targets are the present ones.
 */
import { groupKeyOf, type GroupKeyMode, type GroupAnchor, COHESION_STRENGTH } from "./grouping.js";
import { CHARGE, GROUPED_CHARGE, CONTAIN_STRENGTH, GROUPED_LINK_STRENGTH, PINNED_STRENGTH, collideRadius, LINK_DISTANCE_PAD } from "./layout-forces.js";
import { type FGNode, type FGLink, linkEndId, type XYZ } from "../domains/graph-types.js";
import type { TForceLayoutInput, TPlaces } from "../domains/layout.js";
import { LANE_PLANE_X } from "../domains/views.js";

/** Where the layout gently draws a node outside a lane and outside an anchored group, so the layout stays bounded. */
const ORIGIN = { x: 0, y: 0 };

export type ForceContext = {
	grouped: boolean; // grouping is active (a lane view suppresses it even when the toggle is on)
	groupBy: GroupKeyMode;
	anchors: Map<string, GroupAnchor>; // each group's pack anchor, by group key
	lanePlacement: (id: string) => { x?: number; y: number; z?: number } | undefined; // gantt/sequence lane {y,z} or the td/lr layered {x,y}; the free force returns undefined
	spacing?: number; // multiplicative scale for charge, collision radius, and link rest length
};

/** The refusal of a link that names a node the graph doesn't hold. */
export const linkEndMissingRefusal = (id: string, predicate: string): string => `a link ${predicate} names the node ${id}, which isn't among the nodes placed with it`;

/** Returns what the layout places `nodes` and `links` by. It joins each link to the nodes it names, which every reader of the links finds its ends by, since the graph library's own
 *  forces are removed. */
export function layoutInput(
	nodes: readonly FGNode[],
	links: readonly FGLink[],
	{ grouped, groupBy, anchors, lanePlacement, spacing = 1 }: ForceContext,
	damped: boolean,
): TForceLayoutInput {
	const [indexes, given] = [new Map(nodes.map((n, i) => [n.id, i])), nodes.map((n) => ({ n, lane: lanePlacement(n.id) }))];
	// A calendar's place is computed from its records, so no force but the pull to that place moves a mark: a mark on a lane (a placement on
	// the time axis) doesn't repel or collide, and a link with an end on a lane has no spring.
	const onLane = given.map(({ lane }) => lane?.z !== undefined);
	const radius = Float64Array.from(nodes, (n) => collideRadius(n) * spacing);
	const numbers = (of: (item: (typeof given)[number], i: number) => number[]) => Float64Array.from(given.flatMap(of));
	const joined = links.map((l) => {
		const [source, target] = [l.source, l.target].map((end) => {
			const at = indexes.get(linkEndId(end));
			const node = at === undefined ? undefined : nodes[at];
			if (at === undefined || node === undefined) throw new Error(linkEndMissingRefusal(linkEndId(end), l.predicate));
			return { at, node, room: radius[at] ?? 0, laid: onLane[at] === true };
		}) as [TEnd, TEnd];
		[l.source, l.target] = [source.node, target.node];
		return { source, target };
	});
	return {
		kind: "force",
		damped,
		at: numbers(({ n }) => [n.x ?? Number.NaN, n.y ?? Number.NaN]),
		held: numbers(({ n }) => [n.fx ?? Number.NaN, n.fy ?? Number.NaN]),
		// A pinned view holds each node firmly at its placement: a gantt or sequence lane on {y} in the lanes' plane, or the td/lr layered flow on {x,y}. For a lane view it is the
		// placement the pipeline reads for a node's z. Grouped, each node is drawn to its group's pack anchor. Otherwise a gentle pull to the origin keeps the layout bounded.
		toward: numbers(({ n, lane }) => {
			if (lane !== undefined) return [lane.x ?? LANE_PLANE_X, lane.y, PINNED_STRENGTH];
			const { x, y } = (grouped ? anchors.get(groupKeyOf(n, groupBy)) : undefined) ?? ORIGIN;
			return [x, y, grouped ? COHESION_STRENGTH : CONTAIN_STRENGTH];
		}),
		// Grouped: softer repulsion, so each group settles into a compact disc the ring layout's footprint estimate matches: full-strength charge inflates the discs about 3 times and the
		// enclosure boxes overlap.
		charge: numbers((_, i) => [onLane[i] ? 0 : (grouped ? GROUPED_CHARGE : CHARGE) * spacing]),
		radius: numbers((_, i) => [onLane[i] ? 0 : (radius[i] ?? 0)]),
		ends: Uint32Array.from(joined.flatMap(({ source, target }) => [source.at, target.at])),
		// Rest length sized to clear both endpoints' labels (collide half-widths) plus a pad, so the spring's target matches collision instead of opposing it: connected nodes settle close
		// and edges read short, not stretched.
		length: Float64Array.from(joined, ({ source, target }) => source.room + target.room + LINK_DISTANCE_PAD * spacing),
		// Grouping wins over the wiring: links across groups would otherwise drag whole groups through each other, so while grouped the springs are nearly off and cohesion owns the layout.
		spring: Float64Array.from(joined, ({ source, target }) => (source.laid || target.laid ? 0 : grouped ? GROUPED_LINK_STRENGTH : Number.NaN)),
	};
}

type TEnd = { at: number; node: FGNode; room: number; laid: boolean };

/** Puts each of `nodes` where a layout placed it, apart from one that is held elsewhere by now, as by a reader's drag. */
export function placeAt(nodes: readonly FGNode[], places: TPlaces): void {
	for (const [i, n] of nodes.entries()) [n.x, n.y] = [n.fx ?? places[2 * i], n.fy ?? places[2 * i + 1]];
}

/** Has each node of `stands` stay at its place there, and returns what gives every node back the place and the pin it has now. */
export function standAt(nodes: readonly FGNode[], stands: ReadonlyMap<string, XYZ>): () => void {
	const arranged = nodes.map(({ x, y, z, fx, fy }) => ({ x, y, z, fx, fy }));
	for (const n of nodes) {
		const at = stands.get(n.id);
		if (at !== undefined) Object.assign(n, { ...at, fx: at.x, fy: at.y });
	}
	return () => nodes.forEach((n, i) => void Object.assign(n, arranged[i]));
}
