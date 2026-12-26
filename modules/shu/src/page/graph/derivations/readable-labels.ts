/**
 * Which labels the picture enlarges while it rests. A fit shows every node, so the more nodes a graph holds the smaller each label is
 * drawn, until none can be read. This selects labels to draw at a readable height, none of them over another readable label: one for each
 * group the canvas shows, so a reader can tell what every part of the picture is, and then each further label that hides no other node.
 * Nodes are taken in the order of their rank, which is how many links they hold, since the nodes most linked are what a picture is about.
 *
 * C-DECISION: labels are enlarged at rest rather than wrapped over lines, so no layout has to place its nodes again.
 */
import { boxesMeet, boxHolds, boxWithin, canvasBox, type TCanvasRect, type TClientPoint, type TPxBox } from "./project.js";

/** The least height in px a label's text is read at. */
export const READABLE_LABEL_PX = 11;

/** A node's label as the picture draws it at its natural size: the group its node is drawn in, how many links the node holds, the height of its
 *  text, the node's own pixel, and how far its mark reaches from that pixel. */
export type TDrawnLabel = { id: string; group: string; links: number; textPx: number; at: TClientPoint; reach: TPxBox };

/** The box a label covers with its mark drawn `k` times its natural size about its node's pixel. */
const boxAt = ({ at, reach }: TDrawnLabel, k: number): TPxBox => ({ x: [at.x + reach.x[0] * k, at.x + reach.x[1] * k], y: [at.y + reach.y[0] * k, at.y + reach.y[1] * k] });
const centreOf = ({ x, y }: TPxBox): TClientPoint => ({ x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2 });

/** Returns the ids of the labels to enlarge until their text is `readablePx` high. A label already that high is left as it is, and stands for its
 *  group. A group whose every label would leave the canvas or cover a readable one gets none, since a label over another can't be read. */
export function labelsToEnlarge(labels: readonly TDrawnLabel[], canvas: TCanvasRect, readablePx = READABLE_LABEL_PX): Set<string> {
	const drawn = labels
		.map((label) => ({ ...label, centre: centreOf(boxAt(label, 1)), box: boxAt(label, Math.max(readablePx / label.textPx, 1)) }))
		.filter(({ centre }) => boxHolds(canvasBox(canvas), centre))
		.sort((a, b) => b.links - a.links || (a.id < b.id ? -1 : 1));
	type TPlacedLabel = (typeof drawn)[number];
	const readable = drawn.filter(({ textPx }) => textPx >= readablePx);
	const small = drawn.filter(({ textPx }) => textPx < readablePx);
	const enlarged = new Set<string>();
	const fits = ({ box }: TPlacedLabel): boolean => boxWithin(box, canvas) && !readable.some((other) => boxesMeet(box, other.box));
	const hidesNone = ({ id, box }: TPlacedLabel): boolean => !drawn.some((other) => other.id !== id && boxHolds(box, other.centre));
	const enlarge = (label: TPlacedLabel): void => {
		readable.push(label);
		enlarged.add(label.id);
	};
	const named = new Set(readable.map(({ group }) => group));
	for (const group of new Set(small.map((label) => label.group).filter((group) => !named.has(group)))) {
		const fitting = small.filter((label) => label.group === group && fits(label));
		const chosen = fitting.find(hidesNone) ?? fitting[0];
		if (chosen !== undefined) enlarge(chosen);
	}
	for (const label of small) if (!enlarged.has(label.id) && fits(label) && hidesNone(label)) enlarge(label);
	return enlarged;
}
