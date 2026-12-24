/**
 * Backend-neutral graph-scene vocabulary: the hand-off between per-@type presenters (which state a node's SEMANTICS:
 * what mark and what colour and label) and the paints (3D, SVG) that draw it in their own medium. One
 * vocabulary so the two renders cannot drift, so a new type is a new presenter (one method) and a new backend is a new
 * paint (one translator). Pure + fail-fast validated: a malformed mark throws at this boundary rather than letting
 * a paint render garbage. It doesn't use THREE or the DOM, and is unit-tested headlessly.
 */

/** The visual marks a node can be drawn as. EVERY paint must handle each kind it's given, or throw, never skip silently. */
export const MARK_KINDS = ["chip", "square", "lozenge", "box", "image", "mesh", "marker"] as const;
type MarkKind = (typeof MARK_KINDS)[number];

/** The record a lane's mark is part of, by its id and its title: a timeline groups its lanes under a heading for each. */
export type TLaneSection = { id: string; title: string };

/** Where a box mark is drawn again, from its own place: across its lanes (dy) and along time (dz), at its own length. */
export type TMarkRepeat = { dy: number; dz: number; zExtent: number };

/** A node's presentation, medium-agnostic: the mark and its colour and label. `zExtent` is the mark's
 *  length along the layout axis (a calendar bar's duration, in world units), required for, and only used by, "box".
 *  `image` is the source URL, required for, and only used by, "image". */
export type NodeMark = {
	id: string;
	type: string;
	kind: MarkKind;
	label: string;
	color: string;
	isCluster?: boolean;
	zExtent?: number;
	/** The further places a box is drawn at, as a calendar draws an event that repeats. */
	repeats?: readonly TMarkRepeat[];
	image?: string;
	/** Drawn ghosted (reduced opacity): a schema Property a standard vocabulary declares but the type's data never uses,
	 *  so the full vocabulary reads as present-vs-declared at a glance, not only on hover. */
	faint?: boolean;
};

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** The message for a mark whose kind isn't one of the closed mark kinds. */
export const unknownKindRefusal = (id: string, kind: string): string => `NodeMark ${id}: unknown kind "${kind}"`;
/** The message for a mark that states no colour. */
export const missingColorRefusal = (id: string): string => `NodeMark ${id}: missing color`;
/** The message for a box mark whose zExtent isn't a finite, non-negative number. */
export const boxRequiresZExtentRefusal = (id: string): string => `NodeMark ${id}: box requires a finite zExtent >= 0`;
/** The message for an image mark that states no src. */
export const imageRequiresSrcRefusal = (id: string): string => `NodeMark ${id}: image requires a src`;

/** Fail-fast validation of a presenter's mark, returns it so a presenter can `return assertNodeMark({...})`. */
export function assertNodeMark(m: NodeMark): NodeMark {
	if (!MARK_KINDS.includes(m.kind)) throw new Error(unknownKindRefusal(m.id, m.kind));
	if (!m.color) throw new Error(missingColorRefusal(m.id));
	if (m.kind === "box" && !(finite(m.zExtent) && (m.zExtent as number) >= 0)) throw new Error(boxRequiresZExtentRefusal(m.id));
	if (m.kind === "image" && !m.image) throw new Error(imageRequiresSrcRefusal(m.id));
	return m;
}

/** The cadence of a frame job that runs each frame. */
export const EVERY_FRAME = 1;
