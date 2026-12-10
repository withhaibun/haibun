/**
 * The route an edge's line takes between its marks: where it starts and ends, and how it bends. The scene draws the line, its
 * arrowhead and its label along this route, and the library's particles read the same curve.
 */

import type { TEdgeShape, XYZ } from "../domains/graph-types.js";
import { GANTT_ROW_H } from "./gantt-layout.js";

/** A mark an edge joins: its centre, and half its extent along the time axis (z). */
export type TEdgeEnd = XYZ & { halfLength: number };

/** The share of a loop's reach per unit of curvature. */
const LOOP_REACH = 70;

/** How far an elbow runs along the time axis out of its source's end and into its target's start, longer than an arrowhead. */
const ELBOW_RUN = 4;

/** Returns the elbow a lane view draws an edge as, the usual connector of a gantt chart: out of the source's end along the time axis, across
 *  to the target's row, and into the target's start. Where the target starts before the source's run ends, the elbow crosses back in the gap
 *  between the rows, below the source's row where both share it, so it stays off the bars. */
export function laneElbow(start: XYZ, end: XYZ): TEdgeShape {
	const [out, into] = [start.z + ELBOW_RUN, end.z - ELBOW_RUN];
	const at = (p: XYZ, y: number, z: number): XYZ => ({ x: p.x, y, z });
	if (out <= into) return { kind: "elbow", corners: [at(start, start.y, out), at(end, end.y, out)] };
	const gap = start.y === end.y ? start.y - GANTT_ROW_H / 2 : (start.y + end.y) / 2;
	return { kind: "elbow", corners: [at(start, start.y, out), at(start, gap, out), at(end, gap, into), at(end, end.y, into)] };
}

/** Where the point of an edge's arrowhead stands along its route in a free view, past the middle toward the target's centre. */
const FREE_ARROW_AT = 0.68;

/** Returns the points an edge's line joins in a lane view, where time runs along z: the end of its source's mark and the start of its
 *  target's, so the line doesn't cross either. A free view joins the marks' centres. */
export const laneEdgeEnds = (source: TEdgeEnd, target: TEdgeEnd): { start: XYZ; end: XYZ } => ({
	start: { x: source.x, y: source.y, z: source.z + source.halfLength },
	end: { x: target.x, y: target.y, z: target.z - target.halfLength },
});

/** Returns where the point of an edge's arrowhead stands along its route, from 0 to 1: at the target's start in a lane view, whose
 *  line ends there, and past the middle in a free view, whose line ends under the target's mark. */
export const arrowAt = (lane: boolean): number => (lane ? 1 : FREE_ARROW_AT);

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
