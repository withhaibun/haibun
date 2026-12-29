/// <reference path="../../../force-deps.d.ts" />
/**
 * Where the nodes go: the x and y of each node from the forces force-layout.ts states for it. The simulation is 2D: z is the time
 * axis, assigned from data at each repaint, and physics never touches it.
 *
 * The graph library runs the same simulation internally, which is why the force views' positions were only ever
 * available inside it. Running it here makes every view's positions the scene's own, computed before anything displays
 * them, so a renderer for another medium draws the force views too and the placing is testable without WebGL. It reads
 * and returns arrays alone, so a page runs it in a worker (`entries/graph-layout.worker.ts`).
 */
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force-3d";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import type { TForceLayoutInput, TPlaces } from "../domains/layout.js";

/** How strongly the collision force keeps chips apart. */
const COLLIDE_STRENGTH = 0.9;
const ALPHA_DECAY = 0.06;
const VELOCITY_DECAY = 0.42;
/** Heavy friction for a streamed clump: newcomers settle near their seeds instead of flying across the layout. */
const DAMPED_VELOCITY_DECAY = 0.82;
/** Total tick use for one placement, split by node count so a big graph is placed in a time a reader waits. */
const PLACE_TICK_LIMIT = 60_000;
/** A damped placement's tick count, newcomers only move a short way, so a long run doesn't improve the placement. */
const DAMPED_TICKS = 40;

/** Ticks one placement runs: limit over size, clamped so a small graph settles fully and a big one stays responsive. */
function placeTicksFor(nodeCount: number, damped: boolean): number {
	if (damped) return DAMPED_TICKS;
	return Math.max(30, Math.min(180, Math.round(PLACE_TICK_LIMIT / Math.max(nodeCount, 1))));
}

type TPlaced = { index: number; x: number; y: number; fx?: number; fy?: number };
type TJoined = { index: number };
type TDefaultStrength = (link: unknown, i: number, all: unknown[]) => number;

/** Returns `number`, and undefined where it isn't stated. */
const stated = (number: number): number | undefined => (Number.isNaN(number) ? undefined : number);

/** Places the nodes of `input` by its forces: a spring along each link, repulsion between nodes, room for each node's label, and a pull toward where each belongs. */
// The simulation doesn't add a centre force: d3-force-3d's forceCenter moves every node by the mean of the cloud, which the pull toward the origin already bounds, and d3
// itself documents that as incompatible with positioning forces.
export function placeByForce(input: TForceLayoutInput): TPlaces {
	const { at, held, toward, charge, radius, ends, length, spring, damped } = input;
	const nodes = Array.from(charge, (_, i): TPlaced => {
		const [fx, fy] = [stated(itemAt(held, 2 * i)), stated(itemAt(held, 2 * i + 1))];
		return { index: i, x: fx ?? itemAt(at, 2 * i), y: fy ?? itemAt(at, 2 * i + 1), ...(fx !== undefined && { fx }), ...(fy !== undefined && { fy }) };
	});
	// A streamed merge that only updates properties holds every node, so nothing moves.
	if (nodes.some(({ fx }) => fx === undefined)) {
		const of =
			(numbers: ArrayLike<number>, stride = 1, offset = 0) =>
			(item: unknown) =>
				itemAt(numbers, (item as TJoined).index * stride + offset);
		const link = forceLink(Array.from(length, (_, i) => ({ source: itemAt(ends, 2 * i), target: itemAt(ends, 2 * i + 1) })));
		const byEnds = link.strength() as TDefaultStrength;
		link.strength((l: unknown, i: number, all: unknown[]) => stated(itemAt(spring, i)) ?? byEnds(l, i, all));
		link.distance(of(length));
		const body = forceManyBody();
		body.strength(of(charge));
		const sim = forceSimulation(nodes)
			.numDimensions(2)
			.stop()
			.alphaDecay(ALPHA_DECAY)
			.velocityDecay(damped ? DAMPED_VELOCITY_DECAY : VELOCITY_DECAY)
			.force("link", link)
			.force("charge", body)
			.force("collide", forceCollide().radius(of(radius)).strength(COLLIDE_STRENGTH))
			.force("groupX", forceX(of(toward, 3)).strength(of(toward, 3, 2)))
			.force("groupY", forceY(of(toward, 3, 1)).strength(of(toward, 3, 2)));
		sim.tick(placeTicksFor(nodes.length, damped));
	}
	return Float64Array.from(nodes.flatMap(({ x, y }) => [x, y]));
}
