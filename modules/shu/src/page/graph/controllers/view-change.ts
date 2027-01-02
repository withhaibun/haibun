/**
 * A change of the graph's view, from the reader's choice until its layout rests. The page shows the view before it whole until each record has its place, and then the records, the world of a map or a
 * globe and the camera set out together: a selected record that the canvas draws keeps its pixel, and without one the camera frames the new view as it comes to rest. The layout, its glide and the
 * camera are other parts' work, which this decides when to ask for.
 */
import type { TClientPoint } from "../derivations/project.js";
import { isPlaced, type FGNode } from "../domains/graph-types.js";
import type { FrameMove, ReframeMode, ViewType } from "../domains/views.js";
import type { LayoutTween } from "../machines/layout-tween.js";
import type { CameraController } from "./camera-controller.js";
import type { RepaintController } from "./repaint-controller.js";

/** The world that a map or a globe draws, which moves between its surfaces. */
export type TMovingWorld = {
	/** Whether the code of the chosen surface is on its way, before which the records have no place on it. */
	readonly awaiting: boolean;
	/** The share of its way that the world has come. */
	readonly share: number;
	/** Draws the world of the chosen view, which sets out from where it is drawn. */
	draw(): void;
	/** Draws the world at `share` of its way, and returns whether it arrives. */
	move(share: number): boolean;
};

/** What a held record's change of view measured: how far the record drew from its pixel, and the most that the records and the world were apart, as a share of their way. */
export type THeldChange = Pick<TChosenView, "to" | "projection"> & { node: string; distance: number; apart: number };

/** The view a change goes to, and the camera's aim there. */
export type TChosenView = { readonly to: ViewType; readonly projection: string; readonly aim: ReframeMode };

/** What a view change reads of the scene and calls on it, each at the call. */
export type TViewChangeDeps = {
	world: TMovingWorld;
	tween: Pick<LayoutTween, "share">;
	repainter: () => Pick<RepaintController, "arranging">;
	camera: () => Pick<CameraController, "pixelOf" | "holdPointAtPixel"> & { readonly camera: Pick<CameraController["camera"], "queueFrame"> };
	selectedId: () => string | null;
	nodeOf: (id: string) => FGNode | undefined;
	project: (id: string) => TClientPoint | null;
	view: () => TChosenView;
	/** The world arrived, so the marks of its surface have their places. */
	arrived: () => void;
	held: (change: THeldChange) => void;
};

export class ViewChange {
	/** The framing the chosen view rests in where no selected record is held. */
	#framing: FrameMove | null = null;
	#held: { readonly id: string; readonly at: TClientPoint; readonly view: TChosenView } | undefined;
	#apart = 0;
	#turns = false;

	constructor(private readonly deps: TViewChangeDeps) {}

	/** Whether a chosen view is still to be laid out, until when the page shows the one before it. */
	get arranging(): boolean {
		return this.deps.repainter().arranging || this.deps.world.awaiting;
	}

	/** Whether the world is still on its way. */
	get worldMoves(): boolean {
		return this.deps.world.share < 1;
	}

	/** The reader chose a view. Where the canvas draws no selected record as the change begins, `framing` frames the view once it rests, or nothing does where it is null. */
	choose(framing: FrameMove | null): void {
		this.#framing = framing;
	}

	/** The next change turns the ground of the view to a record under a camera that stays, so it holds no record at its pixel. */
	turn(): void {
		this.#turns = true;
	}

	/** Each record of the chosen view has its place: the world and the camera set out with them. */
	begin(): void {
		const id = this.#turns ? null : this.deps.selectedId();
		this.#turns = false;
		const at = id === null ? null : this.deps.camera().pixelOf(id);
		this.#held = id === null || at === null ? undefined : { id, at, view: this.deps.view() };
		if (this.#held === undefined && this.#framing !== null) this.deps.camera().camera.queueFrame(this.#framing);
		this.#framing = null;
		this.#apart = 0;
		this.deps.world.draw();
	}

	/** Draws the world as far on its way as the records are on theirs, and keeps the held record at its pixel. The world arrives at once where no glide moves a record. */
	step(): void {
		const { world, tween, arrived } = this.deps;
		if (world.move(tween.share ?? 1)) arrived();
		if (tween.share !== undefined && this.worldMoves) this.#apart = Math.max(this.#apart, Math.abs(tween.share - world.share));
		this.#hold();
	}

	/** The layout rests: the held record is at its pixel, and is let go. */
	rests(): void {
		if (this.#held === undefined) return;
		const { id, at, view } = this.#held;
		const now = this.#hold() ? this.deps.project(id) : null;
		if (now !== null) this.deps.held({ node: id, to: view.to, projection: view.projection, distance: Math.hypot(now.x - at.x, now.y - at.y), apart: this.#apart });
		this.#held = undefined;
	}

	/** Keeps the held record at its pixel, and returns whether the graph has one to keep. */
	#hold(): boolean {
		const node = this.#held === undefined ? undefined : this.deps.nodeOf(this.#held.id);
		if (this.#held === undefined || node === undefined || !isPlaced(node)) return false;
		this.deps.camera().holdPointAtPixel(node, this.#held.at, this.#held.view.aim);
		return true;
	}
}
