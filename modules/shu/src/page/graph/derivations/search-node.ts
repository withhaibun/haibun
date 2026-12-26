/**
 * The node a search draws: one virtual node that states the search's words and is linked to every node the search found, so a
 * found node is read by that link rather than by a colour or a glow. The node is scene content, never a record and never a quad.
 * `OffscreenObjects` centres the node's chip on its place (`components/offscreen-objects.ts`), so the node cannot stand among the marks it
 * links: a chip set at the centre of one found node covered the mark the reader searched for. Its place is therefore read off the
 * screen the camera holds: the first corner of the box that holds every mark the canvas draws, kept half a chip beyond those
 * marks, and the first of them whose own chip stands whole inside the picture. The scene frames the found nodes together with this
 * node, so both read in one framing, and the overlay brings each found node outside the view in as a chip at the view's edge.
 */
import { extentCorners, isPlaced, type FGLink, type FGNode, type TExtent, type XYZ } from "../domains/graph-types.js";
import { boxWithin, showsOnCanvas, type TCanvasRect, type TClientPoint, type TPxBox, type TScreen } from "./project.js";

/** The search node's id: a place in the scene that no record's subject can hold. */
export const SEARCH_NODE_ID = "~search";
/** The search node's kind: scene content, so no type colours it as a record's mark is coloured. */
export const SEARCH_NODE_TYPE = "~search";
/** What the link from the search node to each found node states. */
export const SEARCH_LINK_PREDICATE = "found";

/** A mark the scene draws: where its node stands, and what the mark draws about that place along each world axis. */
export type TDrawnMark = { at: XYZ; extent: TExtent };
/** What the search node draws: its chip's box in world units, at the depth its node stands at. */
export type TChipBox = { width: number; height: number };
/** What the node keeps clear of, and what it draws: every mark the scene draws, the found nodes among them, and the chip of the
 *  search's words. */
export type TSearchClearance = { marks: readonly TDrawnMark[]; chip: TChipBox; screen: TScreen };

const reachOf = (values: readonly number[]): readonly [number, number] =>
	values.reduce<readonly [number, number]>((reach, v) => [Math.min(reach[0], v), Math.max(reach[1], v)], [Infinity, -Infinity]);

/** The box the mark `mark` draws, in client pixels: each corner of what it draws about its place, through the camera. */
const drawnBoxOf = (mark: TDrawnMark, screen: TScreen): TPxBox => {
	const corners = extentCorners(mark.at, mark.extent).map((at) => screen.drawsAt(at));
	return { x: reachOf(corners.map((c) => c.x)), y: reachOf(corners.map((c) => c.y)) };
};

/** The least box that holds every drawn box. */
const heldBy = (boxes: readonly TPxBox[]): TPxBox => ({ x: reachOf(boxes.flatMap((b) => [b.x[0], b.x[1]])), y: reachOf(boxes.flatMap((b) => [b.y[0], b.y[1]])) });

/** Where the centre of a chip of half-width `hw` and half-height `hh` stands clear of the marks the box `held` holds: the top-right
 *  corner of that box first, then the reader's way round the rest, each kept half a chip's height beyond those marks. The first
 *  corner whose own chip stands whole on the canvas is taken; where the marks leave no such room the top-right corner holds, since
 *  the node keeps clear of the marks whatever the framing does with the picture. */
const clearCornerOf = ({ x, y }: TPxBox, hw: number, hh: number, canvas: TCanvasRect): TClientPoint => {
	const [right, left] = [x[1] + hw + hh, x[0] - hw - hh];
	const [top, bottom] = [y[0] - hh - hh, y[1] + hh + hh];
	const topRight = { x: right, y: top };
	return (
		[topRight, { x: left, y: top }, { x: right, y: bottom }, { x: left, y: bottom }].find((c) => boxWithin({ x: [c.x - hw, c.x + hw], y: [c.y - hh, c.y + hh] }, canvas)) ??
		topRight
	);
};

/** The search's virtual node: it states `words`, links to each found node `nodeMap` holds placed, and stands clear of every mark
 *  `clearOf.marks` draws, on the plane of the found nodes it links. Undefined where no found node has a place yet, or where the
 *  camera can't yet measure the screen the node is placed against. */
export function searchNodeOf(
	words: string,
	found: readonly string[],
	nodeMap: Map<string, FGNode>,
	clearOf: TSearchClearance,
): { node: FGNode & XYZ; links: FGLink[] } | undefined {
	const { marks, chip, screen } = clearOf;
	const placed = found.flatMap((id) => {
		const node = nodeMap.get(id);
		return node !== undefined && isPlaced(node) ? [node] : [];
	});
	if (placed.length === 0) return undefined;
	const sum = placed.reduce((acc, n) => ({ x: acc.x + n.x, y: acc.y + n.y, z: acc.z + n.z }), { x: 0, y: 0, z: 0 });
	const among: XYZ = { x: sum.x / placed.length, y: sum.y / placed.length, z: sum.z / placed.length };
	const perPx = screen.worldPerPxAt(among);
	if (perPx === null) return undefined;
	// The chip's half box, in the client pixels of the plane the node stands at.
	const [hw, hh] = [chip.width / 2 / perPx, chip.height / 2 / perPx];
	const drawn = marks.map((mark) => drawnBoxOf(mark, screen));
	const seen = drawn.filter((box) => showsOnCanvas(box, screen.canvas));
	const corner = clearCornerOf(heldBy(seen.length > 0 ? seen : drawn), hw, hh, screen.canvas);
	// Back to world: the plane through `among` that faces the camera projects as a similarity, so a pixel across the picture is
	// `perPx` world units along the camera's right, and a pixel down the picture is the same along its down, the negated up.
	const here = screen.drawsAt(among);
	const [across, up] = [(corner.x - here.x) * perPx, (here.y - corner.y) * perPx];
	return {
		node: {
			id: SEARCH_NODE_ID,
			name: words,
			type: SEARCH_NODE_TYPE,
			x: among.x + screen.right.x * across + screen.up.x * up,
			y: among.y + screen.right.y * across + screen.up.y * up,
			z: among.z + screen.right.z * across + screen.up.z * up,
		},
		links: placed.map((n) => ({ source: SEARCH_NODE_ID, target: n.id, predicate: SEARCH_LINK_PREDICATE })),
	};
}
