/**
 * The hit test of the marks of objects outside the picture, in client pixels: an object's chip (drawn over the scene), the box of the record
 * they are joined to, the padding around each chip, and a corridor around each spoke, so a pointer that travels from the record to a chip
 * keeps the marks shown.
 */

export type TOffscreenHit = { kind: "center" } | { kind: "chip"; objectId: string } | { kind: "spoke"; objectId: string; spokeDistance: number; t: number } | { kind: "miss" };

type TPixel = { x: number; y: number };

/** A box by its centre and its size, in client pixels. */
type TPixelBox = TPixel & { width: number; height: number };

/** An object outside the picture as the hit test reads it: its chip's box and the points of the spoke that a pointer can hit, in client pixels. */
export type TOffscreenTarget = { id: string; box: TPixelBox; spokePoints: TPixel[] };

/** The pixels around the record's box and a chip's box that still hit them, and the radius of a spoke's corridor. */
export const HIT_REACH = { centerPadding: 32, chipPadding: 24, radius: 55 } as const;

/** Returns the distance from `p` to the segment from `a` to `b`, and the share of the segment at the nearest point. */
export function pointToSegmentDistance(p: TPixel, a: TPixel, b: TPixel): { distance: number; t: number } {
	const [dx, dy] = [b.x - a.x, b.y - a.y];
	const lenSq = dx * dx + dy * dy;
	const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
	return { distance: Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)), t };
}

/** Whether `p` lies in `box` widened by `padding` on each side. */
export const pointInBox = (p: TPixel, box: TPixelBox, padding: number): boolean =>
	Math.abs(p.x - box.x) <= box.width / 2 + padding && Math.abs(p.y - box.y) <= box.height / 2 + padding;

/** Returns what `pointer` hits: an object's drawn chip, the box of the record that `targets` are joined to where `center` states one,
 *  a chip widened by `chipPadding`, the nearest spoke within its corridor, or a miss. */
export function offscreenHitAt(pointer: TPixel, center: TPixelBox | undefined, targets: readonly TOffscreenTarget[], chipPadding: number = HIT_REACH.chipPadding): TOffscreenHit {
	const onChip = targets.find(({ box }) => pointInBox(pointer, box, 0));
	if (onChip) return { kind: "chip", objectId: onChip.id };
	if (center !== undefined && pointInBox(pointer, center, HIT_REACH.centerPadding)) return { kind: "center" };
	const chip = chipPadding > 0 ? targets.find(({ box }) => pointInBox(pointer, box, chipPadding)) : undefined;
	if (chip) return { kind: "chip", objectId: chip.id };
	let nearest: TOffscreenHit & { kind: "spoke" } = { kind: "spoke", objectId: "", spokeDistance: HIT_REACH.radius, t: 0 };
	for (const { id, spokePoints } of targets)
		for (let i = 1; i < spokePoints.length; i++) {
			const [a, b] = [spokePoints[i - 1], spokePoints[i]];
			if (a === undefined || b === undefined) throw new Error(`the spoke to ${id} is missing point ${i} of its ${spokePoints.length} points`);
			const { distance, t } = pointToSegmentDistance(pointer, a, b);
			if (distance <= nearest.spokeDistance) nearest = { kind: "spoke", objectId: id, spokeDistance: distance, t: (i - 1 + t) / (spokePoints.length - 1) };
		}
	return nearest.objectId === "" ? { kind: "miss" } : nearest;
}
