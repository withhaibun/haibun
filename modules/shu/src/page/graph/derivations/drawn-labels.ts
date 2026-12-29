/**
 * Which labels the picture draws. A text takes far longer to draw than a mark, and most texts of a large graph are too small to read or lie beneath another mark.
 * So the picture draws those a person can read, and no more than its size has room for, however many records the graph holds. A label a person needs is drawn at any size.
 */
import { drawnOver, type TDrawnRank } from "./draw-order.js";
import { boxHolds, showsOnCanvas, type TCanvasRect, type TPxBox } from "./project.js";
import { centreOf, PlacedBoxes } from "./readable-labels.js";

/** The least height in px at which a label's text is drawn, below which its words are no longer told apart. */
export const LEAST_LABEL_PX = 3;
/** The part of the picture, in square px, for which one label is drawn at most. */
// C-DECISION: about the room a label takes at the height it is read at, so labels that stand clear of each other are all drawn, and a dense part is thinned.
export const PX_PER_LABEL = 2_000;

/** How much a person needs a label: what they selected or point at, what a preview, a search or a focus lights, or neither. */
export const LABEL_NEED = { none: 0, lit: 1, chosen: 2 } as const;
export type TLabelNeed = (typeof LABEL_NEED)[keyof typeof LABEL_NEED];

/** Whether a label of text `textPx` high is one the picture may draw. */
export const mayDraw = (need: TLabelNeed, textPx: number): boolean => need !== LABEL_NEED.none || textPx >= LEAST_LABEL_PX;

/** A label the picture may draw: what it belongs to, how much a person needs it, how many links it holds, where it stands in the order of drawing,
 *  the pixels it is drawn on, with its mark where it has one that covers what is beneath it. */
export type TLabelCandidate<T> = { of: T; id: string; need: TLabelNeed; links: number; rank: TDrawnRank; box: TPxBox; covers: boolean };

/** Returns what of `candidates` the picture `canvas` draws the labels of. */
export function labelsToDraw<T>(candidates: readonly TLabelCandidate<T>[], canvas: TCanvasRect): T[] {
	const over = new PlacedBoxes<TPxBox>(canvas);
	const shown = candidates.filter(({ box }) => showsOnCanvas(box, canvas)).sort((a, b) => (drawnOver(a.rank, b.rank) ? -1 : 1));
	const clear = shown.filter(({ need, box, covers }) => {
		const middle = centreOf(box);
		const covered = need === LABEL_NEED.none && over.some({ x: [middle.x, middle.x], y: [middle.y, middle.y] }, (other) => boxHolds(other, middle));
		if (covers && !covered) over.place(box, box);
		return !covered;
	});
	const room = Math.floor((canvas.width * canvas.height) / PX_PER_LABEL);
	const ranked = clear.sort((a, b) => b.need - a.need || b.links - a.links || (a.id < b.id ? -1 : 1));
	return ranked.filter(({ need }, i) => need === LABEL_NEED.chosen || i < room).map(({ of }) => of);
}
