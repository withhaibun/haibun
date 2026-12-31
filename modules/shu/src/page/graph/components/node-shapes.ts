/** What every drawing of a mark shares: its face on the lanes, the order of its layers, and how far it reaches. */
import type { NodeMark } from "../domains/graph-scene.js";
import { GANTT_BAR_H, GANTT_MIN_BAR_W } from "../derivations/gantt-layout.js";
import { chipHalfHeight, chipText, collideRadius, type LayoutNode } from "../derivations/layout-forces.js";
import type { THalfExtent } from "../derivations/grouping.js";

/** A plane geometry that turns about y, as THREE's does, returning itself. */
type TTurnable<G> = { rotateY(angle: number): G };

/** Returns the face a lane view's camera looks at, `w` long along time (z) and `h` tall: a plane turned from x onto z. A bar and a
 *  group's box in a lane view are drawn as this face alone, since a box's side faces would show past its outline. */
export const laneFace = <G>(three: { PlaneGeometry: new (w: number, h: number) => TTurnable<G> }, w: number, h: number): G => new three.PlaneGeometry(w, h).rotateY(Math.PI / 2);

/** How a mark's parts layer over its render order: its fill, then its one outline, then the plate a group's title stands on, then its
 *  text, so text is drawn over the fill whatever their depth order, as a focus pop that scales the mark toward the camera changes it. */
export const MARK_LAYER = { fill: 0, outline: 1, plate: 2, text: 3 } as const;

/** Returns the half-extents of the mark `mark` draws for the node `n`: a bar's height and half its time on the plane its outline is drawn
 *  on, and a chip's half-width and half-height, which a billboard shows without depth. */
export const markHalfExtent = (mark: NodeMark, n: LayoutNode): THalfExtent =>
	mark.kind === "box"
		? { rx: 0, ry: GANTT_BAR_H / 2, rz: Math.max(mark.zExtent ?? 0, GANTT_MIN_BAR_W) / 2 }
		: { rx: collideRadius(n), ry: chipHalfHeight(chipText(n.name, n.note), n.isCluster), rz: 0 };
