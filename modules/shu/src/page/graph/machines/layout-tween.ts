/**
 * The ghost tween of a layout change: the final layout is solved off-screen, and every node glides along one eased path
 * from where it was to where it lands, while links follow. The physics doesn't move the nodes during the glide; the tween
 * writes their pins each frame, along the axes the layout places. The data places a node along any other axis, as the recorded time places it
 * along z, so the tween doesn't write there.
 */
import type { FGNode, TAxis } from "../domains/graph-types.js";

/** Where a node is along each axis the layout places. */
type TPlace = Partial<Record<TAxis, number>>;
type TActive = { start: number; axes: readonly TAxis[]; from: ReadonlyMap<string, TPlace>; to: ReadonlyMap<string, TPlace> };

/** The field that pins a node along each axis. */
const PIN = { x: "fx", y: "fy", z: "fz" } as const satisfies Record<TAxis, keyof FGNode>;
const AXES = Object.keys(PIN) as TAxis[];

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

	/**
	 * Take each placed node's target along `axes`, those the layout places, rewind every node to its start and pin it there, so the first drawn
	 * frame is the layout before the change. `anchorId` names the node the reader last chose: the whole solved layout is translated so that node
	 * comes to rest where it was, which keeps the reader's reference point still and the layout's shape unchanged. A node without a start, which
	 * the change revealed, starts at its target.
	 */
	begin(now: number, from: ReadonlyMap<string, TPlace>, nodes: readonly FGNode[], axes: readonly TAxis[], anchorId: string | null): void {
		const unplaced = nodes.find((n) => axes.some((axis) => n[axis] === undefined));
		if (unplaced) throw new Error(unplacedNodeRefusal(unplaced.id));
		const anchorFrom = anchorId === null ? undefined : from.get(anchorId);
		const anchorTo = nodes.find(({ id }) => id === anchorId);
		const shiftAlong = (axis: TAxis): number => (anchorFrom?.[axis] === undefined || anchorTo?.[axis] === undefined ? 0 : anchorFrom[axis] - anchorTo[axis]);
		const shifts = axes.map((axis) => ({ axis, by: shiftAlong(axis) }));
		const to = new Map(nodes.map((n): [string, TPlace] => [n.id, Object.fromEntries(shifts.map(({ axis, by }) => [axis, (n[axis] as number) + by]))]));
		for (const n of nodes) {
			const start = from.get(n.id) ?? (to.get(n.id) as TPlace);
			for (const axis of axes) n[axis] = n[PIN[axis]] = start[axis];
		}
		this.#active = { start: now, axes, from, to };
	}

	/** Ease each node's pin toward its target for the frame at `now`. Returns whether the tween has reached its end. */
	step(now: number, nodeOf: (id: string) => FGNode | undefined, reducedMotion: boolean): boolean {
		const active = this.#active;
		if (active === undefined) throw new Error("LayoutTween: step was called while no tween is running. Call begin first.");
		const e = reducedMotion ? 1 : this.ease(Math.min((now - active.start) / this.durationMs, 1));
		for (const [id, start] of active.from) {
			const [target, n] = [active.to.get(id), nodeOf(id)];
			if (target === undefined || n === undefined) continue;
			for (const axis of active.axes) {
				const [f, t] = [start[axis], target[axis]];
				if (f !== undefined && t !== undefined) n[PIN[axis]] = f + (t - f) * e;
			}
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
