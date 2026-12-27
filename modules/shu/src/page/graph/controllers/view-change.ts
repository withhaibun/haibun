/**
 * A change of the graph's view, from the reader's choice until its layout rests: a selected record that the canvas draws keeps its pixel, and
 * without one the camera frames the new view as it comes to rest. The world of a map or a globe moves with the records on it. The layout, its
 * glide and the camera are other parts' work, which this decides when to ask for.
 */
import type { TClientPoint } from "../derivations/project.js";
import { isPlaced, type FGNode } from "../domains/graph-types.js";
import type { FrameMove, ReframeMode } from "../domains/views.js";
import type { LayoutTween } from "../machines/layout-tween.js";
import type { CameraController } from "./camera-controller.js";
import type { RepaintController } from "./repaint-controller.js";

/** The world that a map or a globe draws, which moves between its surfaces. */
export type TMovingWorld = {
	/** Whether the code of the active surface is on its way, before which the records have no place on it. */
	readonly awaiting: boolean;
	/** The share of its way that the world has come. */
	readonly share: number;
	/** Draws the world at `share` of its way, and returns whether it arrives. */
	move(share: number): boolean;
};

/** What a held record's change of view measured: how far the record drew from its pixel, and the most that the records and the world were apart, as a share of their way. */
export type THeldChange = { node: string; distance: number; apart: number };

/** What a view change reads of the scene and calls on it, each at the call. */
export type TViewChangeDeps = {
	world: TMovingWorld;
	tween: Pick<LayoutTween, "share">;
	repainter: () => Pick<RepaintController, "arranging">;
	camera: () => Pick<CameraController, "pixelOf" | "holdPointAtPixel"> & { readonly camera: Pick<CameraController["camera"], "queueFrame"> };
	selectedId: () => string | null;
	nodeOf: (id: string) => FGNode | undefined;
	project: (id: string) => TClientPoint | null;
	/** The aim of the active view. */
	aim: () => ReframeMode;
	/** The world arrived, so the marks of its surface have their places. */
	arrived: () => void;
	held: (change: THeldChange) => void;
};

export class ViewChange {
	#held: { readonly id: string; readonly at: TClientPoint } | undefined;
	#apart = 0;

	constructor(private readonly deps: TViewChangeDeps) {}

	/** Whether a chosen layout is still to be laid out, until when the nodes rest where the layout before it left them. */
	get arranging(): boolean {
		return this.deps.repainter().arranging || this.deps.world.awaiting;
	}

	/** Whether the world is still on its way. */
	get worldMoves(): boolean {
		return this.deps.world.share < 1;
	}

	/** Begins a change, before a record moves. Where the canvas draws no selected record, `framing` frames the new view once it rests, or nothing does where it is null. */
	begin(framing: FrameMove | null): void {
		const id = this.deps.selectedId();
		const at = id === null ? null : this.deps.camera().pixelOf(id);
		this.#held = id === null || at === null ? undefined : { id, at };
		if (this.#held === undefined && framing !== null) this.deps.camera().camera.queueFrame(framing);
	}

	/** The records begin their glide. */
	glides(): void {
		this.#apart = 0;
	}

	/** Draws the world as far on its way as the records are on theirs, and keeps the held record at its pixel. The world waits for a layout to be
	 *  solved, and arrives at once where none moves a record. */
	step(): void {
		const { world, tween, repainter, arrived } = this.deps;
		if (world.move(repainter().arranging ? 0 : (tween.share ?? 1))) arrived();
		if (tween.share !== undefined && this.worldMoves) this.#apart = Math.max(this.#apart, Math.abs(tween.share - world.share));
		this.#hold();
	}

	/** The layout rests: the held record is at its pixel, and is let go. A rest before the chosen layout is laid out is the one before it, which ends nothing. */
	rests(): void {
		if (this.#held === undefined || this.arranging) return;
		const { id, at } = this.#held;
		const now = this.#hold() ? this.deps.project(id) : null;
		if (now !== null) this.deps.held({ node: id, distance: Math.hypot(now.x - at.x, now.y - at.y), apart: this.#apart });
		this.#held = undefined;
	}

	/** Keeps the held record at its pixel, and returns whether the graph has one to keep. */
	#hold(): boolean {
		const node = this.#held === undefined ? undefined : this.deps.nodeOf(this.#held.id);
		if (this.#held === undefined || node === undefined || !isPlaced(node)) return false;
		this.deps.camera().holdPointAtPixel(node, this.#held.at, this.deps.aim());
		return true;
	}
}
