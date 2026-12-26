/**
 * The layout of the marks of objects outside the picture: where along the picture's edge each object is marked. An object may be joined
 * by a link to a record the picture shows, such as the neighbour of a hovered record, or stand alone, such as a followed record that the
 * reader moved out of the picture. An object inside the picture isn't marked, since the scene draws it. A joined object's chip is placed
 * where its link's curve crosses the margin, so its spoke lies on the edge the scene draws. Where the curve crosses closer to the
 * record than the chip is wide, and for an object that stands alone, the chip is placed where the line from the middle of the picture
 * toward the object reaches the margin, and a joined one's spoke runs straight to it. Chips that overlap are then moved apart, and each is kept whole inside the picture
 * and clear of what covers it. The farther an object is from the picture, the smaller its chip (`offscreenScale`), so a reader sees which are near.
 */
import { isPlaced, linkEndId, type FGLink, type FGNode, type XYZ } from "../domains/graph-types.js";

/** An object to mark while it is outside the picture, and the link by which a shown record is joined to it, where one is. */
export type TOffscreenObject = { node: FGNode & XYZ; joined?: { link: FGLink; direction: "out" | "in" } };
type TJoinedObject = Required<TOffscreenObject>;

/** The neighbours of a record, and how many more it has than these. */
export type TNeighbourhood = { objects: TJoinedObject[]; more: number };

/** An object outside the picture as it is marked: its chip's place and scale, and for a joined one the points of its spoke and the place of its predicate. */
export type TOffscreenPlaced = { node: FGNode & XYZ; pos: XYZ; scale: number; spoke?: { predicate: string; predicatePos: XYZ; points: XYZ[] } };

/** A point in normalized device coordinates, and whether it is in front of the camera. */
type TNdcPoint = { x: number; y: number; inFront: boolean };

/** A box of the picture's plane, in world units: its middle, from the middle of the picture, and its size. */
type TPlaneBox = { sx: number; sy: number; w: number; h: number };

/** The camera as the layout reads it: its right and up directions, its projection, and, at the point the layout starts from, the picture's half
 *  extents in world units, what covers the picture, and how many world units one unit of the smallest chip is drawn at. */
export type TOffscreenView = {
	basis: { right: XYZ; up: XYZ };
	project: (point: XYZ) => TNdcPoint;
	half: { width: number; height: number };
	covers: readonly TPlaneBox[];
	unit: number;
};

/** How many neighbours of a record are marked; a count chip states the rest. */
export const MAX_NEIGHBOURS = 16;
/** The curvature of the scene's links, which a spoke follows. */
export const GRAPH_LINK_CURVATURE = 0.25;
export const OFFSCREEN_CHIP_HEIGHT = 4.2;
/** The share of the viewport's half extent within which a chip is placed, which leaves the edge itself clear. */
export const OFFSCREEN_MARGIN = 0.88;
/** How much larger than the smallest chip the chip of an object just outside the picture is. */
export const NEAR_ENLARGEMENT = 0.7;
/** How many doublings of an object's distance bring its chip from the largest scale to the smallest, in equal parts. */
const DOUBLINGS_TO_SMALLEST = 6;
/** The width a chip's avatar and padding add to its text. */
const CHIP_PADDING = 6;
const CHIP_TEXT = { base: 2, perChar: 0.85, maxChars: 64 } as const;
const SPOKE_SEGMENTS = 12;
const CROSSING_ITERATIONS = 24;
/** The most passes that move chips apart; the passes end once no two chips overlap. */
const RELAX_PASSES = 512;
/** The space kept between two chips and beside what covers the picture, and the height of a chip's row. */
const CHIP_GAP = 3;
const CHIP_ROW = OFFSCREEN_CHIP_HEIGHT + 1.2;
/** An overlap below which two chips count as spaced. */
const SPACED = 0.01;
/** A projected length below which a direction doesn't state an angle. */
const NO_DIRECTION = 0.001;

const add = (p: XYZ, d: XYZ, k: number): XYZ => ({ x: p.x + d.x * k, y: p.y + d.y * k, z: p.z + d.z * k });
const dot = (a: XYZ, b: XYZ): number => a.x * b.x + a.y * b.y + a.z * b.z;
const minus = (a: XYZ, b: XYZ): XYZ => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const within = ({ x, y, inFront }: TNdcPoint, margin: number): boolean => inFront && Math.abs(x) <= margin && Math.abs(y) <= margin;

/** Returns the point at share `u` of the curved link from `center` (u = 0) to `neighbour` (u = 1), on the quadratic Bézier
 *  curve three-forcegraph draws for a link of `GRAPH_LINK_CURVATURE` from its source to its target. */
function pointAlongLink(center: XYZ, neighbour: XYZ, direction: "out" | "in", u: number): XYZ {
	const [source, target, t] = direction === "out" ? [center, neighbour, u] : [neighbour, center, 1 - u];
	const d = minus(target, source);
	const offset = d.x !== 0 || d.y !== 0 ? { x: d.y, y: -d.x, z: 0 } : { x: -d.z, y: 0, z: 0 };
	const control = add(add(source, d, 0.5), offset, GRAPH_LINK_CURVATURE);
	const [a, b, c] = [(1 - t) ** 2, 2 * (1 - t) * t, t ** 2];
	return { x: a * source.x + b * control.x + c * target.x, y: a * source.y + b * control.y + c * target.y, z: a * source.z + b * control.z + c * target.z };
}

const spokeOf = ({ node, joined }: TJoinedObject, from: XYZ, toU: number): XYZ[] =>
	Array.from({ length: SPOKE_SEGMENTS + 1 }, (_, i) => pointAlongLink(from, node, joined.direction, (i / SPOKE_SEGMENTS) * toU));

/** Returns the width of a chip that reads `name`, in the units of a chip, before its text is measured. */
export const offscreenChipWidth = (name: string): number => 2 * (CHIP_TEXT.base + Math.min(name.length, CHIP_TEXT.maxChars) * CHIP_TEXT.perChar) + CHIP_PADDING;

/** Returns the scale of the chip of an object `distance` from the middle of a picture whose half extents are `half`: the largest for an object at the
 *  picture's corner or closer, and smaller by an equal part for each doubling of the distance, down to 1, the scale at which its text can still be read. */
export const offscreenScale = (distance: number, half: TOffscreenView["half"]): number => {
	const doublings = Math.log2(Math.max(1, distance / Math.hypot(half.width, half.height)));
	return 1 + NEAR_ENLARGEMENT * Math.max(0, 1 - doublings / DOUBLINGS_TO_SMALLEST);
};

/** Returns the placed neighbours of the record `id`, each by its first link, the first `MAX_NEIGHBOURS` of them, and how many more there are. */
export function neighbourhoodOf(id: string, nodeMap: ReadonlyMap<string, FGNode>, links: Iterable<FGLink>): TNeighbourhood {
	const neighbours = new Map<string, TJoinedObject>();
	for (const link of links) {
		const [from, to] = [linkEndId(link.source), linkEndId(link.target)];
		const [otherId, direction] = from === id ? [to, "out" as const] : [from, "in" as const];
		if ((from === id) === (to === id) || neighbours.has(otherId)) continue;
		const node = nodeMap.get(otherId);
		if (node && isPlaced(node)) neighbours.set(otherId, { node, joined: { link, direction } });
	}
	return { objects: [...neighbours.values()].slice(0, MAX_NEIGHBOURS), more: Math.max(0, neighbours.size - MAX_NEIGHBOURS) };
}

/** Returns the share of a joined object's link at which its curve leaves the margin, by bisection. */
function crossingOf({ node, joined }: TJoinedObject, from: XYZ, view: TOffscreenView): number {
	let [inside, outside] = [0, 1];
	for (let i = 0; i < CROSSING_ITERATIONS; i++) {
		const mid = (inside + outside) / 2;
		if (within(view.project(pointAlongLink(from, node, joined.direction, mid)), OFFSCREEN_MARGIN)) inside = mid;
		else outside = mid;
	}
	return inside;
}

/** Returns the middle of the picture, at the depth of `from`. */
function pictureCentre(from: XYZ, { basis, half, project }: TOffscreenView): XYZ {
	const { x, y } = project(from);
	return add(add(from, basis.right, -x * half.width), basis.up, -y * half.height);
}

/** Returns where the line from `centre`, the middle of the picture, toward `object` reaches the margin. A direction too short to state an
 *  angle takes `spread`, the object's share of a turn, so the chip is on the margin. */
function marginPoint(centre: XYZ, object: XYZ, spread: number, { basis, half }: TOffscreenView): XYZ {
	const d = minus(object, centre);
	const [sx, sy] = [dot(d, basis.right), dot(d, basis.up)];
	const [dx, dy] = Math.hypot(sx, sy) > NO_DIRECTION ? [sx, sy] : [Math.cos(2 * Math.PI * spread), Math.sin(2 * Math.PI * spread)];
	const t = OFFSCREEN_MARGIN * Math.min(Math.abs(dx) > NO_DIRECTION ? half.width / Math.abs(dx) : Infinity, Math.abs(dy) > NO_DIRECTION ? half.height / Math.abs(dy) : Infinity);
	return add(add(centre, basis.right, dx * t), basis.up, dy * t);
}

/** Moves overlapping chips apart in the camera's plane, each pair along the direction in which it overlaps less, and keeps each chip whole inside the
 *  picture and clear of what covers it. A chip's place is its middle, and a spoke ends at its chip. */
function relax(placed: TOffscreenPlaced[], centre: XYZ, { basis, half, covers, unit }: TOffscreenView): void {
	const chips = placed.map((p) => {
		const [sx, sy, w] = [dot(minus(p.pos, centre), basis.right), dot(minus(p.pos, centre), basis.up), offscreenChipWidth(p.node.name) * unit * p.scale];
		const row = CHIP_ROW * unit * p.scale;
		return { p, sx, sy, was: { sx, sy }, w, row, most: { x: Math.max(0, half.width - w / 2), y: Math.max(0, half.height - row / 2) } };
	});
	const inside = (at: number, most: number): number => Math.min(most, Math.max(-most, at));
	/** Moves `chip` off `cover` by the shortest way that keeps it inside the picture. Returns whether it moved. */
	const uncover = (chip: (typeof chips)[number], cover: TPlaneBox): boolean => {
		const [reachX, reachY] = [(chip.w + cover.w) / 2 + CHIP_GAP * unit, (chip.row + cover.h) / 2 + CHIP_GAP * unit];
		if (reachX - Math.abs(chip.sx - cover.sx) <= SPACED || reachY - Math.abs(chip.sy - cover.sy) <= SPACED) return false;
		const beside = [-1, 1].flatMap((side) => [
			{ sx: cover.sx + side * reachX, sy: chip.sy },
			{ sx: chip.sx, sy: cover.sy + side * reachY },
		]);
		const lengthTo = ({ sx, sy }: { sx: number; sy: number }): number => Math.abs(sx - chip.sx) + Math.abs(sy - chip.sy);
		const [to] = beside.filter(({ sx, sy }) => Math.abs(sx) <= chip.most.x && Math.abs(sy) <= chip.most.y).sort((a, b) => lengthTo(a) - lengthTo(b));
		if (to !== undefined) [chip.sx, chip.sy] = [to.sx, to.sy];
		return to !== undefined;
	};
	for (let [pass, apart] = [0, false]; pass < RELAX_PASSES && !apart; pass++) {
		apart = true;
		for (const [i, a] of chips.entries())
			for (const b of chips.slice(i + 1)) {
				const [dx, dy] = [b.sx - a.sx, b.sy - a.sy];
				const overlapX = (a.w + b.w) / 2 + CHIP_GAP * unit - Math.abs(dx);
				const overlapY = (a.row + b.row) / 2 + CHIP_GAP * unit - Math.abs(dy);
				if (overlapX <= SPACED || overlapY <= SPACED) continue;
				apart = false;
				if (overlapX < overlapY) [a.sx, b.sx] = [a.sx - (overlapX / 2) * (dx < 0 ? -1 : 1), b.sx + (overlapX / 2) * (dx < 0 ? -1 : 1)];
				else [a.sy, b.sy] = [a.sy - (overlapY / 2) * (dy < 0 ? -1 : 1), b.sy + (overlapY / 2) * (dy < 0 ? -1 : 1)];
			}
		for (const chip of chips) {
			[chip.sx, chip.sy] = [inside(chip.sx, chip.most.x), inside(chip.sy, chip.most.y)];
			if (covers.filter((cover) => uncover(chip, cover)).length > 0) apart = false;
		}
	}
	for (const { p, sx, sy, was } of chips) {
		p.pos = add(add(p.pos, basis.right, sx - was.sx), basis.up, sy - was.sy);
		if (p.spoke) p.spoke.points[p.spoke.points.length - 1] = p.pos;
	}
}

/** Returns where each of `objects` that is outside the picture is marked. `from` is the place of the record they are joined to, or a point the
 *  camera looks at where they stand alone. */
export function placeOffscreen(from: XYZ, objects: readonly TOffscreenObject[], view: TOffscreenView): TOffscreenPlaced[] {
	const centre = pictureCentre(from, view);
	const placed = objects.flatMap(({ node, joined }, i): TOffscreenPlaced[] => {
		if (within(view.project(node), 1)) return [];
		const away = minus(node, centre);
		const scale = offscreenScale(Math.hypot(away.x, away.y, away.z), view.half);
		const edge = () => marginPoint(centre, node, i / objects.length, view);
		if (joined === undefined) return [{ node, pos: edge(), scale }];
		const [{ link, direction }, u] = [joined, crossingOf({ node, joined }, from, view)];
		const leaves = pointAlongLink(from, node, direction, u);
		const reach = minus(leaves, from);
		if (Math.hypot(reach.x, reach.y, reach.z) >= offscreenChipWidth(node.name) * view.unit * scale) {
			const points = spokeOf({ node, joined }, from, u);
			return [{ node, pos: leaves, scale, spoke: { predicate: link.predicate, predicatePos: pointAlongLink(from, node, direction, u / 2), points } }];
		}
		const pos = edge();
		return [{ node, pos, scale, spoke: { predicate: link.predicate, predicatePos: add(from, minus(pos, from), 0.5), points: [add(from, minus(pos, from), 0), pos] } }];
	});
	relax(placed, centre, view);
	return placed;
}

/** Returns the curve of the link to every joined object inside the picture, which a virtual node that the scene doesn't draw is linked by. */
export const drawnLinks = (from: XYZ, objects: readonly TOffscreenObject[], view: TOffscreenView): XYZ[][] =>
	objects.flatMap(({ node, joined }) => (joined !== undefined && within(view.project(node), 1) ? [spokeOf({ node, joined }, from, 1)] : []));
