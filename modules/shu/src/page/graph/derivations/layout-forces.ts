/**
 * The numbers of the graph's layout: how strongly its nodes repel, how long its links are, how far a view draws a node to its place, and the room a node's label takes.
 */
import { ellipsize } from "@haibun/core/lib/domains/util.js";
import type { TNodeNote } from "../../../domains/graph-model.js";

export const CHARGE = -90;
export const GROUPED_CHARGE = -45;
// Ungrouped, a gentle pull toward the origin so the layout can't grow without bound: disconnected nodes (without links or
// group cohesion) would otherwise repel each other off-frame forever. Weak enough not to distort connected structure,
// strong enough to keep the whole graph within a fixed camera, so the view never has to chase it by zooming.
export const CONTAIN_STRENGTH = 0.05;
export const GROUPED_LINK_STRENGTH = 0.08; // while grouped, links orient connected nodes within and across groups while cohesion holds groups together
// Link rest length: long enough to clear both endpoints' labels (their collide half-widths) plus a small gap, so the
// spring's target matches the collision instead of opposing it, connected nodes settle close and edges read short.
// Unset, d3-force-3d defaults to a fixed 30, shorter than wide labels, so charge/collision win and edges stretch long.
export const LINK_DISTANCE_PAD = 24;
// A pinned view places nodes at fixed targets (gantt and calendar slots, sequence lanes, the td/lr layered flow). The
// positional pull is strong (like cohesion) so a node holds its slot; the ghost-tween glides common nodes there on a
// view-type change.
export const PINNED_STRENGTH = 0.35; // the positional-force strength a pinned view holds nodes at (a polymorphic tuning; the gantt SIZING consts are in ./gantt-layout.ts)
/** Text and strokes on a node chip, dark on the light type-colour fill. */
export const NODE_TEXT_COLOR = "#000000";

export type LayoutNode = { name: string; isCluster?: boolean; note?: TNodeNote };

/** The margin of a label's plate around its measured text, in font size units. */
export const LABEL_PLATE_PAD = 0.12;

/** The world height of an edge's label. */
export const EDGE_LABEL_TEXT_HEIGHT = 2;
/** The chip's text height in world units, shared by sprite construction, the collision force, and readable-scale math. */
export const chipTextHeight = (n: { isCluster?: boolean }): number => (n.isCluster ? 4 : 3);

/** Labels longer than this are truncated for the chip text, so a long base64 @id (status list, multibase key, embedded
 *  JSON) can't render as a hundreds-of-units-wide chip that blows up both the layered cross-axis and the grouped
 *  footprint. The same cap bounds collideRadius below so the collision half-width matches the truncated chip. */
export const MAX_LABEL_CHARS = 64;

/** How much of a DID names its method, and how many of its last characters tell it from another. */
const [DID_METHOD, DID_TAIL] = [/^did:[a-z0-9]+:/, 6];

/** Bound a chip/node label to MAX_LABEL_CHARS with an ellipsis, and a DID to its method and its end, since the DIDs of one method begin alike: the ONE place a long id (status list, multibase key,
 *  embedded JSON) is shortened for display, so the chip's world width stays bounded and matches collideRadius. */
export const truncateLabel = (s: string): string => {
	const method = DID_METHOD.exec(s)?.[0];
	return method === undefined || s.length <= method.length + DID_TAIL ? ellipsize(s, MAX_LABEL_CHARS) : `${method}…${s.slice(-DID_TAIL)}`;
};

/** Returns the text of a node's chip: its label, and under it each line its note draws. */
export const chipText = (label: string, note: TNodeNote | undefined): string => [label, ...(note?.lines ?? []).flatMap(({ drawn }) => drawn ?? [])].join("\n");

/** The height of a line of a chip's text, and what a chip adds above and below its lines, in font size units. */
const [LINE_HEIGHT, CHIP_PAD] = [1.2, 0.8];
/** The half-height of the chip that draws `text`, in world units. */
export const chipHalfHeight = (text: string, isCluster = false): number => ((text.split("\n").length * LINE_HEIGHT + CHIP_PAD) * chipTextHeight({ isCluster })) / 2;

/** The half-width of the chip that draws `text`, in world units, which every layout reads to keep chips apart: its longest line, bounded by
 *  MAX_LABEL_CHARS: past the cap the chip text is truncated, so the half-width stops growing with the raw label length. */
export const labelHalfWidth = (text: string, isCluster = false): number => {
	const h = chipTextHeight({ isCluster });
	return h * 0.6 + Math.min(Math.max(...text.split("\n").map(({ length }) => length)), MAX_LABEL_CHARS) * h * 0.28;
};

/** Whether the chips that draw `a` and `b` are one size, so a layout holds for either. */
export const sameChipSize = (a: string, b: string): boolean => labelHalfWidth(a) === labelHalfWidth(b) && chipHalfHeight(a) === chipHalfHeight(b);

/** A node chip's half-width, which the collision force keeps chips apart by. */
export const collideRadius = (n: LayoutNode): number => labelHalfWidth(chipText(n.name, n.note), n.isCluster);
