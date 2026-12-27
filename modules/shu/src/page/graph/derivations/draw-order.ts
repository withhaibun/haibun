/**
 * The one order in which the scene draws the marks of the records, the last on top, which a pick reads to take the mark a person sees. A bar is drawn before every chip.
 * Of two chips or two bars, the one whose object states the lower order is drawn first, as a focus states it, then the farther along the camera's view, then the one the graph holds first.
 */
import type { NodeVisual, XYZ } from "../domains/graph-types.js";

/** The depths told apart: what lies nearer together than one of these counts as one depth, so a rounding of the camera's turn doesn't state an order. */
const DEPTHS_PER_UNIT = 1e4;

/** Returns how far `at` lies along the unit vector `forward`. */
export const depthAlong = (at: XYZ, forward: XYZ): number => Math.round((at.x * forward.x + at.y * forward.y + at.z * forward.z) * DEPTHS_PER_UNIT) / DEPTHS_PER_UNIT;

/** Where a mark stands in that order: its group, which three.js sorts by first, the order its object states, and its depth. */
export type TDrawnRank = { readonly group: number; readonly order: number; readonly depth: number };

/** The group a mark's parts are drawn in: a bar stands among the scene's own objects, under a group's title, and a chip by the order it states. */
export const groupOf = (onLanes: boolean, order: number): number => (onLanes ? 0 : order);

export const rankOf = ({ onLanes, object }: Pick<NodeVisual, "onLanes" | "object">, at: XYZ, forward: XYZ): TDrawnRank => {
	const order = object.renderOrder;
	return { group: groupOf(onLanes, order), order, depth: depthAlong(at, forward) };
};

/** Whether the mark of rank `a`, which the graph holds after that of rank `b`, is drawn over it. */
export const drawnOver = (a: TDrawnRank, b: TDrawnRank): boolean => (a.group !== b.group ? a.group > b.group : a.order !== b.order ? a.order > b.order : a.depth <= b.depth);
