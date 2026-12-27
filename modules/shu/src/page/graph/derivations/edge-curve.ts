/**
 * The curve an edge runs along, as the cubics its route is drawn from: one for a line, a bend or a loop, and one for each run of an elbow. The scene draws a band along each,
 * stands the edge's arrowhead and its label on it, and picks the edge by how near the pointer's ray passes it, and the library's particles follow it.
 */
import type { TEdgeCurve, TEdgeRoute, XYZ } from "../domains/graph-types.js";

/** The four points of a cubic Bézier curve. */
export type TCubic = readonly [XYZ, XYZ, XYZ, XYZ];

/** The straight runs a bent cubic is drawn and measured in. */
export const CURVE_STEPS = 16;

const between = (a: XYZ, b: XYZ, t: number): XYZ => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
/** Returns the straight cubic from `a` to `b`. */
export const straight = (a: XYZ, b: XYZ): TCubic => [a, between(a, b, 1 / 3), between(a, b, 2 / 3), b];

/** Returns the cubics of the route's line. */
export function cubicsOf({ start, end, shape }: TEdgeRoute): TCubic[] {
	if (shape.kind === "line") return [straight(start, end)];
	if (shape.kind === "loop") return [[start, ...shape.controls, end]];
	if (shape.kind === "bend") return [[start, between(start, shape.control, 2 / 3), between(end, shape.control, 2 / 3), end]];
	const points = [...shape.corners, end];
	return points.map((to, i) => straight(i === 0 ? start : (points[i - 1] ?? start), to));
}

/** A ray from `origin` along the unit vector `along`, and how far from it, for each unit along it, still counts as on it. */
export type TReachingRay = { origin: XYZ; along: XYZ; reach: number };

const pointOf = ([a, b, c, d]: TCubic, t: number): XYZ => {
	const s = 1 - t;
	const [wa, wb, wc, wd] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
	return { x: wa * a.x + wb * b.x + wc * c.x + wd * d.x, y: wa * a.y + wb * b.y + wc * c.y + wd * d.y, z: wa * a.z + wb * b.z + wc * c.z + wd * d.z };
};

export class EdgeCurve implements TEdgeCurve {
	readonly cubics: readonly TCubic[];
	/** Whether each cubic is a straight run. */
	readonly #straight: boolean;

	constructor(route: TEdgeRoute) {
		this.cubics = cubicsOf(route);
		this.#straight = route.shape.kind === "line" || route.shape.kind === "elbow";
	}

	/** The points the curve is drawn through. It is measured where it is read, since a graph holds many edges and reads few of them again. */
	#points(): XYZ[] {
		const first = this.cubics[0]?.[0];
		if (first === undefined) return [];
		if (this.#straight) return [first, ...this.cubics.map(([, , , end]) => end)];
		return this.cubics.flatMap((cubic) => Array.from({ length: CURVE_STEPS + 1 }, (_, i) => pointOf(cubic, i / CURVE_STEPS)));
	}

	/** Returns the curve's length, and the point at each length along it that `at` states, from the length. */
	measured(at: (length: number) => readonly number[]): { length: number; points: XYZ[] } {
		const drawn = this.#points();
		const ends = [0];
		for (let i = 1; i < drawn.length; i++) {
			const [a, b] = [drawn[i - 1] as XYZ, drawn[i] as XYZ];
			ends.push((ends[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
		}
		const length = ends.at(-1) ?? 0;
		const points = at(length).map((reached) => {
			const i = Math.max(
				1,
				Math.min(
					drawn.length - 1,
					ends.findIndex((end) => end >= Math.min(reached, length)),
				),
			);
			const [from, to] = [ends[i - 1] ?? 0, ends[i] ?? 0];
			return between(drawn[i - 1] as XYZ, drawn[i] as XYZ, to === from ? 0 : (Math.max(0, reached) - from) / (to - from));
		});
		return { length, points };
	}

	/** Returns the point at the share `u` of the curve's length. */
	getPoint(u: number): XYZ {
		return this.measured((length) => [u * length]).points[0] as XYZ;
	}

	getLength(): number {
		return this.measured(() => []).length;
	}

	/** Returns how far along `ray` it passes the curve's line, `width` wide, or undefined where it passes outside the line and the ray's reach. */
	passedAt(ray: TReachingRay, width: number): number | undefined {
		if (!this.#mayPass(ray, width)) return undefined;
		const points = this.#points();
		let nearest: number | undefined;
		for (let i = 1; i < points.length; i++) {
			const at = passesRun(ray, points[i - 1] as XYZ, points[i] as XYZ, width);
			if (at !== undefined && (nearest === undefined || at < nearest)) nearest = at;
		}
		return nearest;
	}

	/** Whether the ray may pass the curve, which lies within its cubics' points: each point is read against the ray's two sides, so most edges of a graph need no more. */
	#mayPass({ origin, along, reach }: TReachingRay, width: number): boolean {
		// Two directions across the ray, no longer than one unit, so a point reads no farther from the ray than it is.
		const [sx, sy, sz] = Math.abs(along.y) < 0.9 ? [along.z, 0, -along.x] : [0, -along.z, along.y];
		const [ux, uy, uz] = [along.y * sz - along.z * sy, along.z * sx - along.x * sz, along.x * sy - along.y * sx];
		let [left, right, low, high, margin] = [Infinity, -Infinity, Infinity, -Infinity, 0];
		for (const cubic of this.cubics)
			for (const p of cubic) {
				const [x, y, z] = [p.x - origin.x, p.y - origin.y, p.z - origin.z];
				const [across, rise] = [x * sx + y * sy + z * sz, x * ux + y * uy + z * uz];
				[left, right, low, high] = [Math.min(left, across), Math.max(right, across), Math.min(low, rise), Math.max(high, rise)];
				margin = Math.max(margin, width / 2, reach * (x * along.x + y * along.y + z * along.z));
			}
		return left <= margin && right >= -margin && low <= margin && high >= -margin;
	}
}

/** Returns how far along the ray it passes the straight run from `a` to `b`, `width` wide, or undefined where it doesn't. */
function passesRun({ origin, along, reach }: TReachingRay, a: XYZ, b: XYZ, width: number): number | undefined {
	const [px, py, pz] = [a.x - origin.x, a.y - origin.y, a.z - origin.z];
	const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
	const [pa, da] = [px * along.x + py * along.y + pz * along.z, dx * along.x + dy * along.y + dz * along.z];
	// The straight line from `a` to `b` as it is seen along the ray, which stands at the origin of that picture.
	const [qx, qy, qz, ex, ey, ez] = [px - pa * along.x, py - pa * along.y, pz - pa * along.z, dx - da * along.x, dy - da * along.y, dz - da * along.z];
	const across = ex * ex + ey * ey + ez * ez;
	const t = across === 0 ? 0 : Math.max(0, Math.min(1, -(qx * ex + qy * ey + qz * ez) / across));
	const at = pa + da * t;
	return at > 0 && Math.hypot(qx + ex * t, qy + ey * t, qz + ez * t) <= Math.max(width / 2, reach * at) ? at : undefined;
}
