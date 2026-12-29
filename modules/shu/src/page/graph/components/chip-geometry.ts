/** The quads of a chip in the plane it faces, where the record's point is the origin: numbers alone, which the scene's batches draw and a test reads without a GPU. */
import { GLOW_SPREAD } from "../derivations/highlight.js";

/** Side length (in fontSize units) of the square marker drawn when labels are hidden. */
const COMPACT_SIZE = 1.35;
/** Background padding around the measured text, in fontSize units. */
const PAD_X = 0.55;
const PAD_Y = 0.32;
/** Avatar badge: padding either side of the initials, and the gap between the badge and the label, in fontSize units. */
export const AVATAR_PAD_X = 0.3;
const AVATAR_GAP = 0.22;
/** The chip's edge, in fontSize units, drawn beyond the background on every side. */
const BORDER_WIDTH = 0.09;
/** A hair of background beyond the node's point on the top-left, so a pick AT the exact anchor point is inside the chip. Imperceptible; the text still starts on the point. */
const PICK_MARGIN = 0.12;
/** A lozenge's height and the padding either side of its name, in fontSize units, and how far each of its pointed ends reaches, in its heights. */
const LOZENGE = { height: 1.44, padX: 0.35, cap: 0.55 } as const;

/** Where the label starts, given the measured width of the avatar's initials: the badge plus the gap after it. */
export const avatarLeadX = (initialsWidth: number, fontSize: number): number => initialsWidth + fontSize * (AVATAR_PAD_X * 2 + AVATAR_GAP);

/** A quad about the record's point: its middle and its size. */
export type TQuad = { x: number; y: number; w: number; h: number };

/** A chip's quads: its body, the edge drawn beyond it and the badge at its leading edge where it has one. `cap` is how far a pointed end reaches in, in the chip's heights. */
type TChipGeometry = { body: TQuad; border: TQuad; badge?: TQuad; cap: number };

const grown = ({ x, y, w, h }: TQuad, by: number): TQuad => ({ x, y, w: w + by * 2, h: h + by * 2 });

/** Returns the glow behind a mark: it reaches past the mark by a share of its HEIGHT on every side (not its width), so a long label glows
 *  as thickly as a short one: a width-proportional reach would smear a wide chip and pinch a narrow one. */
export const glowOf = ({ x, y, w, h }: TQuad): TQuad => ({ x, y, w: w + h * GLOW_SPREAD, h: h * (1 + GLOW_SPREAD) });

/** Returns the quads of a chip around its measured text. `leadX` is 0 for a chip without an avatar; the badge spans the chip's left edge up to the gap before the label. */
export function chipGeometry(textBounds: readonly [number, number, number, number], leadX: number, fontSize: number): TChipGeometry {
	const [minX, minY, maxX, maxY] = textBounds; // anchorX left, anchorY top → minX ≈ 0, maxY ≈ 0 (the text's own origin)
	const margin = fontSize * PICK_MARGIN;
	const w = leadX + (maxX - minX) + fontSize * PAD_X + margin; // avatar + text width + right pad + left margin
	const h = maxY - minY + fontSize * PAD_Y + margin; // text height + bottom pad + top margin
	const y = maxY + margin - h / 2; // the margin above the text's top
	const body = { x: -margin + w / 2, y, w, h };
	const badgeW = leadX - fontSize * AVATAR_GAP + margin;
	// The chip's edge: a hairline beyond the background on every side. A type colour is a light pastel, so on the
	// light theme a chip and the page are near the same value, without an edge the chip doesn't have a shape at all.
	return { body, border: grown(body, fontSize * BORDER_WIDTH), ...(leadX > 0 && { badge: { x: -margin + badgeW / 2, y, w: badgeW, h } }), cap: 0 };
}

/** Returns the quads of a compact chip without its label text: centred on the node's point, widened beyond a square only when multi-letter initials need room. */
export function compactChipGeometry(fontSize: number, initialsWidth?: number): TChipGeometry {
	const h = fontSize * COMPACT_SIZE;
	const w = initialsWidth === undefined ? h : Math.max(h, initialsWidth + fontSize * AVATAR_PAD_X * 2);
	const body = { x: 0, y: 0, w, h };
	return { body, border: grown(body, fontSize * BORDER_WIDTH), cap: 0 };
}

/** Returns the quads of a lozenge centred on the record's point: a flat middle that holds a name `nameWidth` wide, between two pointed ends; without a name, the ends alone. */
export function lozengeGeometry(nameWidth: number | undefined, fontSize: number): TChipGeometry {
	const h = fontSize * LOZENGE.height;
	const body = { x: 0, y: 0, w: (nameWidth === undefined ? 0 : nameWidth + 2 * LOZENGE.padX * fontSize) + 2 * LOZENGE.cap * h, h };
	return { body, border: body, cap: LOZENGE.cap };
}
