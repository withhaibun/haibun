/**
 * The route an edge's line takes between its marks: where it starts and ends, and how it bends. The scene draws the line, its
 * arrowhead and its label along this route, and the library's particles read the same curve.
 */

import type { TEdgeRoute, TEdgeShape, XYZ } from "../domains/graph-types.js";
import { GANTT_ROW_H } from "./gantt-layout.js";

/** A mark an edge joins: its centre, and half its extent along the time axis (z). */
export type TEdgeEnd = XYZ & { halfLength: number };

/** The share of a loop's reach per unit of curvature. */
const LOOP_REACH = 70;

/** How far an elbow runs along the time axis out of its source's end and into its target's start, longer than an arrowhead. */
const ELBOW_RUN = 4;

/** The direction along the time axis (z) an edge's route leaves its source: later where the target follows it, earlier where the target
 *  precedes it. */
export type TAlong = 1 | -1;

/** The points an edge's line joins in a lane view, and the direction along time its route leaves the source. */
export type TLaneEnds = { start: XYZ; end: XYZ; along: TAlong };

/** Returns the elbow a lane view draws an edge as, the usual connector of a gantt chart: out of the source along the time axis `along`,
 *  across to the target's row, and into the target. The segment across the rows stands in the gap along time between the two marks. Where
 *  the marks overlap in time, so the segment out of the source passes the target's side, the elbow crosses back in the gap between the
 *  rows, below the source's row where both share it, so it stays off the bars. */
export function laneElbow({ start, end, along }: TLaneEnds): TEdgeShape {
	const [out, into] = [start.z + along * ELBOW_RUN, end.z - along * ELBOW_RUN];
	const at = (p: XYZ, y: number, z: number): XYZ => ({ x: p.x, y, z });
	if (along * (into - out) >= 0) return { kind: "elbow", corners: [at(start, start.y, out), at(end, end.y, out)] };
	const gap = start.y === end.y ? start.y - GANTT_ROW_H / 2 : (start.y + end.y) / 2;
	return { kind: "elbow", corners: [at(start, start.y, out), at(start, gap, out), at(end, gap, into), at(end, end.y, into)] };
}

/** Where the point of an edge's arrowhead stands along its route in a free view, past the middle toward the target's centre. */
export const FREE_ARROW_AT = 0.68;

/** Returns the points an edge's line joins in a lane view, where time runs along z, and the direction its route leaves the source: the side
 *  of each mark that faces the other, so the line runs in the gap along time between them and doesn't cross either. Where the target
 *  precedes the source, as an Action a later one requires does, that is the source's start and the target's end; otherwise the source's
 *  end and the target's start. A free view joins the marks' centres. */
export const laneEdgeEnds = (source: TEdgeEnd, target: TEdgeEnd): TLaneEnds => {
	const along: TAlong = target.z + target.halfLength <= source.z - source.halfLength ? -1 : 1;
	return { start: { x: source.x, y: source.y, z: source.z + along * source.halfLength }, end: { x: target.x, y: target.y, z: target.z - along * target.halfLength }, along };
};

/** Where it stands in a lane view, whose line ends at the target's side. */
const LANE_ARROW_AT = 1;

/** Returns the route of an edge in a lane view: an elbow between the sides of its marks that face each other along time. */
export function laneRoute(source: TEdgeEnd, target: TEdgeEnd): TEdgeRoute {
	const ends = laneEdgeEnds(source, target);
	return { start: ends.start, end: ends.end, shape: laneElbow(ends), arrowAt: LANE_ARROW_AT };
}

/** Returns the route of a message between two lifelines: straight from its source's row to the target's lane at that row. */
export const rowRoute = (start: XYZ, end: XYZ): TEdgeRoute => ({ start, end: { ...end, z: start.z }, shape: { kind: "line" }, arrowAt: LANE_ARROW_AT });

/** Returns the route of an edge in a free view: from centre to centre, bent by `curvature`. */
export const freeRoute = (start: XYZ, end: XYZ, curvature: number): TEdgeRoute => ({ start, end, shape: edgeShape(start, end, curvature), arrowAt: FREE_ARROW_AT });

/** How far an arc bends out from its marks, for each unit between them. */
const ARC_BEND = 0.4;
/** Returns the route of an edge between two marks of a tree that isn't one of the tree's own, as an arc between the sides of its marks. `out` is the way the tree grows, and `half` each
 *  mark's half-length along it. Where one mark stands past the other, the arc joins the sides that face each other. Where they stand side by side, it leaves and enters the side toward `out`,
 *  so it runs beside the marks between them. */
export function arcRoute(start: XYZ, end: XYZ, out: { x: number; y: number }, half: { start: number; end: number }): TEdgeRoute {
	const toward = (p: XYZ, by: number): XYZ => ({ x: p.x + out.x * by, y: p.y + out.y * by, z: p.z });
	const ahead = (end.x - start.x) * out.x + (end.y - start.y) * out.y;
	const past = Math.abs(ahead) > half.start + half.end;
	const [leaves, enters] = past ? [Math.sign(ahead), -Math.sign(ahead)] : [1, 1];
	const [from, to] = [toward(start, leaves * half.start), toward(end, enters * half.end)];
	const bend = ARC_BEND * Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
	return { start: from, end: to, shape: { kind: "loop", controls: [toward(from, leaves * bend), toward(to, enters * bend)] }, arrowAt: LANE_ARROW_AT };
}

/** Returns an orthogonal elbow route between `start` and `end`, stepping along the primary axis to the midpoint before turning.
 *  Falls back to a curved self-loop when endpoints coincide, or a straight line when already axis-aligned. */
export function orthogonalElbow(start: XYZ, end: XYZ, preferVertical = false): TEdgeRoute {
	const [dx, dy, dz] = [end.x - start.x, end.y - start.y, end.z - start.z];
	if (dx === 0 && dy === 0 && dz === 0) return freeRoute(start, end, 0.25);
	if (Math.abs(dx) < 1 || Math.abs(dy) < 1) return { start, end, shape: { kind: "line" }, arrowAt: FREE_ARROW_AT };
	const midZ = (start.z + end.z) / 2;
	const vertical = preferVertical ? Math.abs(dy) > 1 : Math.abs(dy) > Math.abs(dx);
	const corners: XYZ[] = vertical
		? [
				{ x: start.x, y: (start.y + end.y) / 2, z: midZ },
				{ x: end.x, y: (start.y + end.y) / 2, z: midZ },
			]
		: [
				{ x: (start.x + end.x) / 2, y: start.y, z: midZ },
				{ x: (start.x + end.x) / 2, y: end.y, z: midZ },
			];
	return { start, end, shape: { kind: "elbow", corners }, arrowAt: FREE_ARROW_AT };
}

/** Returns how an edge from `start` to `end` bends by `curvature`. A bend's control point stands off the line's midpoint by
 *  `curvature` times the line's length, at a right angle to the line in the x/y plane, or in the y/z plane for a line along z.
 *  An edge whose ends are one point is drawn as a loop. */
export function edgeShape(start: XYZ, end: XYZ, curvature: number): TEdgeShape {
	if (curvature === 0) return { kind: "line" };
	const [dx, dy, dz] = [end.x - start.x, end.y - start.y, end.z - start.z];
	if (dx === 0 && dy === 0 && dz === 0) {
		const reach = curvature * LOOP_REACH;
		return {
			kind: "loop",
			controls: [
				{ ...start, y: start.y + reach },
				{ ...start, x: start.x + reach },
			],
		};
	}
	// The line crossed with z, or with y where the line runs along z.
	const [ox, oy, oz] = dx !== 0 || dy !== 0 ? [dy, -dx, 0] : [-dz, 0, dx];
	return { kind: "bend", control: { x: (start.x + end.x) / 2 + curvature * ox, y: (start.y + end.y) / 2 + curvature * oy, z: (start.z + end.z) / 2 + curvature * oz } };
}
