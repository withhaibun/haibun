/**
 * Which labels the picture enlarges while it rests. A fit shows every node, so the more nodes a graph holds the smaller each label is
 * drawn, until none can be read. This selects labels to draw at a readable height, none of them over another readable label: one for each
 * group the canvas shows, so a reader can tell what every part of the picture is, and then each further label that hides no other node.
 * Nodes are taken in the order of their rank, which is how many links they hold, since the nodes most linked are what a picture is about.
 *
 * A box that states a note is read against the boxes beside it, so a picture that holds one draws every label at one size: the greatest at which
 * none touches another, up to the readable height.
 *
 * C-DECISION: labels are enlarged at rest rather than wrapped over lines, so no layout has to place its nodes again.
 */
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { boxesMeet, boxHolds, boxWithin, canvasBox, type TCanvasRect, type TClientPoint, type TPxBox } from "./project.js";

/** The least height in px a label's text is read at. */
export const READABLE_LABEL_PX = 11;
/** The greatest height in px a label's text is drawn at over a map or a globe, so a reader who zooms in sees what lies beneath the labels. */
export const LARGEST_LABEL_PX = 16;

/** A node's label as the picture draws it at its natural size: the group its node is drawn in, how many links the node holds, whether it states a note, the
 *  height of its text, the node's own pixel, and how far its mark reaches from that pixel. */
export type TDrawnLabel = { id: string; group: string; links: number; noted: boolean; textPx: number; at: TClientPoint; reach: TPxBox };

/** The box a label covers with its mark drawn `k` times its natural size about its node's pixel. */
const boxAt = ({ at, reach }: TDrawnLabel, k: number): TPxBox => ({ x: [at.x + reach.x[0] * k, at.x + reach.x[1] * k], y: [at.y + reach.y[0] * k, at.y + reach.y[1] * k] });
/** The side in px of a cell of the canvas. A label drawn at the readable height covers a few of them. */
const CELL_PX = 32;
/** The boxes placed on the canvas, each in every cell it covers, so what stands about a label is found without comparing it with every other. */
export class PlacedBoxes<T> {
	/** The items of each cell, a row of cells after another. */
	readonly #cells: T[][];
	readonly #columns: number;
	constructor(private readonly canvas: TCanvasRect) {
		this.#columns = this.#cell(canvas.width, canvas.width) + 1;
		this.#cells = Array.from({ length: this.#columns * (this.#cell(canvas.height, canvas.height) + 1) }, () => []);
	}

	/** The cell `px` from the canvas's edge stands in, the nearest one where it's off the canvas. */
	#cell = (px: number, size: number): number => Math.floor(Math.min(Math.max(px, 0), size) / CELL_PX);

	/** Whether `test` holds of the items of a cell that `box` covers. It stops at the first. */
	#someCell({ x, y }: TPxBox, test: (items: T[]) => boolean): boolean {
		const { left, top, width, height } = this.canvas;
		const [from, to, last] = [this.#cell(x[0] - left, width), this.#cell(x[1] - left, width), this.#cell(y[1] - top, height)];
		for (let row = this.#cell(y[0] - top, height); row <= last; row++)
			for (let column = from; column <= to; column++) if (test(itemAt(this.#cells, row * this.#columns + column))) return true;
		return false;
	}

	place(box: TPxBox, item: T): void {
		this.#someCell(box, (items) => {
			items.push(item);
			return false;
		});
	}

	/** Whether an item placed in a cell that `box` covers answers `test`. */
	some(box: TPxBox, test: (item: T) => boolean): boolean {
		return this.#someCell(box, (items) => items.some(test));
	}
}

/** The pixel in the middle of a box. */
export const centreOf = ({ x, y }: TPxBox): TClientPoint => ({ x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2 });

/** How many times its size a reach of `px` may be drawn within `room`: any, where it doesn't reach that way. */
const reaches = (room: number, px: number): number => (px <= 0 ? Number.POSITIVE_INFINITY : room / px);
/** The least room in px between two boxes that are enlarged to one size. */
const BOX_GAP_PX = 6;
/** How many times its natural size each of `a` and `b` may be drawn before they touch along one axis, where `a` stands first on it. */
const clearAlong = (axis: "x" | "y", a: TDrawnLabel, b: TDrawnLabel): number => {
	const [room, needed] = [b.at[axis] - a.at[axis] - BOX_GAP_PX, a.reach[axis][1] - b.reach[axis][0]];
	return room <= 0 ? 0 : reaches(room, needed);
};
/** Returns the height in px of the text of every one of `labels` at the greatest size at which none touches another or leaves the canvas, up to
 *  `readablePx`, or undefined where that is no larger than they are drawn. */
function commonHeight(labels: readonly TDrawnLabel[], canvas: TCanvasRect, readablePx: number): number | undefined {
	const shown = canvasBox(canvas);
	const textPx = Math.max(...labels.map((label) => label.textPx));
	let k = readablePx / textPx;
	for (const [i, a] of labels.entries()) {
		for (const b of labels.slice(i + 1)) k = Math.min(k, Math.max(clearAlong("x", a, b), clearAlong("x", b, a), clearAlong("y", a, b), clearAlong("y", b, a)));
		if (!boxWithin(boxAt(a, 1), canvas)) continue;
		for (const axis of ["x", "y"] as const) k = Math.min(k, reaches(a.at[axis] - shown[axis][0], -a.reach[axis][0]), reaches(shown[axis][1] - a.at[axis], a.reach[axis][1]));
	}
	return k > 1 ? k * textPx : undefined;
}

/** Returns the height in px to draw the text of each label at that the picture enlarges, by its node's id. */
export function enlargedLabels(labels: readonly TDrawnLabel[], canvas: TCanvasRect, readablePx = READABLE_LABEL_PX): Map<string, number> {
	if (!labels.some(({ noted }) => noted)) return new Map([...labelsToEnlarge(labels, canvas, readablePx)].map((id) => [id, readablePx]));
	const height = commonHeight(labels, canvas, readablePx);
	return new Map(height === undefined ? [] : labels.map(({ id }) => [id, height]));
}

/** Returns the ids of the labels to enlarge until their text is `readablePx` high. A label already that high is left as it is, and stands for its
 *  group. A group whose every label would leave the canvas or cover a readable one gets none, since a label over another can't be read. */
export function labelsToEnlarge(labels: readonly TDrawnLabel[], canvas: TCanvasRect, readablePx = READABLE_LABEL_PX): Set<string> {
	const drawn = labels
		.map((label) => ({ ...label, centre: centreOf(boxAt(label, 1)), box: boxAt(label, Math.max(readablePx / label.textPx, 1)) }))
		.filter(({ centre }) => boxHolds(canvasBox(canvas), centre))
		.sort((a, b) => b.links - a.links || (a.id < b.id ? -1 : 1));
	type TPlacedLabel = (typeof drawn)[number];
	const [centres, readable] = [new PlacedBoxes<TPlacedLabel>(canvas), new PlacedBoxes<TPxBox>(canvas)];
	const small = drawn.filter(({ textPx }) => textPx < readablePx);
	const named = new Set<string>();
	for (const label of drawn) {
		const { centre, box, textPx, group } = label;
		centres.place({ x: [centre.x, centre.x], y: [centre.y, centre.y] }, label);
		if (textPx < readablePx) continue;
		readable.place(box, box);
		named.add(group);
	}
	const enlarged = new Set<string>();
	const fits = ({ box }: TPlacedLabel): boolean => boxWithin(box, canvas) && !readable.some(box, (other) => boxesMeet(box, other));
	const hidesNone = new Set(small.filter((label) => !centres.some(label.box, (other) => other !== label && boxHolds(label.box, other.centre))));
	const enlarge = ({ id, box }: TPlacedLabel): void => {
		readable.place(box, box);
		enlarged.add(id);
	};
	const smallByGroup = new Map<string, TPlacedLabel[]>();
	for (const label of small) {
		if (named.has(label.group)) continue;
		const list = smallByGroup.get(label.group);
		if (list !== undefined) list.push(label);
		else smallByGroup.set(label.group, [label]);
	}
	for (const groupMembers of smallByGroup.values()) {
		const fitting = groupMembers.filter(fits);
		const chosen = fitting.find((label) => hidesNone.has(label)) ?? fitting[0];
		if (chosen !== undefined) enlarge(chosen);
	}
	for (const label of hidesNone) if (!enlarged.has(label.id) && fits(label)) enlarge(label);
	return enlarged;
}
