/**
 * The ghost tween of a layout change: the final layout is solved off-screen, and every node glides along one eased path
 * from where it was to where it lands, in depth as in the plane, while links follow. The physics doesn't move the nodes during the glide: the
 * tween writes their places and their pins each frame, since the simulation takes a pin in the plane alone.
 */
import { type FGNode, isPlaced, type TAxis, type XYZ } from "../domains/graph-types.js";

/** The path along which a surface that turns takes a place on it, from `at` at the start of its turn. */
export type TTurnPath = (at: XYZ, share: number) => XYZ;
type TActive = { start: number; share: number; turning: TTurnPath | undefined; from: ReadonlyMap<string, XYZ>; to: ReadonlyMap<string, XYZ> };

/** The field that pins a node along each axis. */
const PIN = { x: "fx", y: "fy", z: "fz" } as const satisfies Record<TAxis, keyof FGNode>;
const AXES = Object.keys(PIN) as TAxis[];

/** Places a node at `at` and pins it there. */
const moveTo = (n: FGNode, at: XYZ): void => {
	for (const axis of AXES) n[axis] = n[PIN[axis]] = at[axis];
};

/** The refusal of a node the layout left without a position, which the layout must place before the tween begins. */
export const unplacedNodeRefusal = (id: string): string => `LayoutTween: node ${id} lacks a position, so the layout must place it before the tween begins`;

export class LayoutTween {
	#active: TActive | undefined;

	/** `ease` maps the elapsed share of `durationMs` to the share of the path a node has covered. */
	constructor(
		private readonly durationMs: number,
		private readonly ease: (share: number) => number,
	) {}

	get running(): boolean {
		return this.#active !== undefined;
	}

	/** The share of the path that the nodes have covered, or undefined while no tween runs. */
	get share(): number | undefined {
		return this.#active?.share;
	}

	/**
	 * Take each node's target, rewind every node to its start and pin it there, so the first drawn frame is the layout before the change.
	 * `anchorId` names the node the reader last chose: the whole solved layout is translated in the plane so that node comes to rest where it was,
	 * which keeps the reader's reference point still and the layout's shape unchanged. Its depth is what the data states. A node without a start, which
	 * the change revealed, starts at its target. A node on a surface that turns goes with it along `turning`, and not straight through the surface.
	 */
	begin(now: number, from: ReadonlyMap<string, XYZ>, nodes: readonly FGNode[], anchorId: string | null, turning?: TTurnPath): void {
		const placed = nodes.map((n) => {
			if (!isPlaced(n)) throw new Error(unplacedNodeRefusal(n.id));
			return n;
		});
		const [anchorFrom, anchorTo] = anchorId === null ? [] : [from.get(anchorId), placed.find(({ id }) => id === anchorId)];
		const shift = anchorFrom === undefined || anchorTo === undefined ? { x: 0, y: 0 } : { x: anchorFrom.x - anchorTo.x, y: anchorFrom.y - anchorTo.y };
		const to = new Map(placed.map(({ id, x, y, z }): [string, XYZ] => [id, { x: x + shift.x, y: y + shift.y, z }]));
		for (const n of placed) moveTo(n, from.get(n.id) ?? (to.get(n.id) as XYZ));
		this.#active = { start: now, share: 0, turning, from, to };
	}

	/** Ease each node toward its target for the frame at `now`. Returns whether the tween has reached its end. */
	step(now: number, nodeOf: (id: string) => FGNode | undefined, reducedMotion: boolean): boolean {
		const active = this.#active;
		if (active === undefined) throw new Error("LayoutTween: step was called while no tween is running. Call begin first.");
		const e = reducedMotion ? 1 : this.ease(Math.min((now - active.start) / this.durationMs, 1));
		active.share = e;
		for (const [id, start] of active.from) {
			const [target, n] = [active.to.get(id), nodeOf(id)];
			if (target === undefined || n === undefined) continue;
			const moves = AXES.some((axis) => start[axis] !== target[axis]); // a node beside the surface doesn't turn with it
			const [at, end] = moves && active.turning !== undefined ? [active.turning(start, e), active.turning(start, 1)] : [start, start];
			moveTo(n, { x: at.x + (target.x - end.x) * e, y: at.y + (target.y - end.y) * e, z: at.z + (target.z - end.z) * e });
		}
		return e >= 1;
	}

	/** End the tween: each node rests at its target, and its pin is released, except where `keepsPin` holds, since a node the
	 *  reader placed or chose stays where it is. */
	finish(nodes: Iterable<FGNode>, keepsPin: (id: string) => boolean): void {
		const active = this.#active;
		if (active === undefined) throw new Error("LayoutTween: finish was called while no tween is running. Call begin first.");
		for (const n of nodes) {
			Object.assign(n, active.to.get(n.id));
			const kept = keepsPin(n.id);
			for (const axis of AXES) n[PIN[axis]] = kept ? n[axis] : undefined;
		}
		this.#active = undefined;
	}
}
