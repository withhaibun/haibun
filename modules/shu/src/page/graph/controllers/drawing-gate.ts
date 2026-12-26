/**
 * The gate that selects, each frame, whether the graph scene draws. The scene draws on demand: a motion in progress keeps it drawing, a
 * discrete change (data, selection, resize, theme) draws for a grace of frames, and a change made between ticks is drawn by the next one. Otherwise the gate pauses the scene's frame jobs and
 * its renderer. The gate also measures what a drawn frame takes, records why the scene draws and how long each reason lasted, and
 * holds the breath of the active node's glow on wall time.
 */
import type { TClock } from "../../ports.js";
import { recordViewBlip } from "../../controllers/blip-controller.js";
import { BREATH_MS } from "../derivations/highlight.js";
import { DEFAULT_REGULATION_THRESHOLDS, evaluateRegulation, newRegulationState, recordFrameTime } from "../derivations/regulation.js";
import { GRAPH_DRAWING_BLIP, GRAPH_FRAME_BLIP, GRAPH_REGULATION_BLIP, type TDrawingReason, type TWakeCause } from "../../../domains/graph-blips.js";
import type { TGraphFrameLoop, TGraphFrameTime } from "../ports.js";

/** What changes where the picture's marks are drawn, or how large. The other reasons to draw light, ease or write over marks that stay. */
const MOVES_MARKS: ReadonlySet<TDrawingReason> = new Set(["drag", "tween", "settle", "data", "camera", "arrange", "resize", "theme", "label"]);
/** The gate's frames of grace after a discrete change that doesn't name its own. */
const DIRTY_GRACE_FRAMES = 2;
/** The cadence of the canvas-geometry check, in frames, which runs even while the scene is idle. */
const CANVAS_GEOMETRY_EVERY = 15;

/** What the gate reads of the scene and the calls it makes on it, each read at the call. */
export type TDrawingGateDeps = {
	/** The scene's element, which names the view of each blip. */
	host: Element;
	clock: TClock;
	/** States whether what the scene shows still changes, for a reader who waits for the rest. */
	busy: (changing: boolean) => void;
	dragging: () => boolean;
	tweening: () => boolean;
	engineFrozen: () => boolean;
	magnifying: () => boolean;
	/** Whether a mark's light is on its way. */
	lighting: () => boolean;
	offscreenMoving: () => boolean;
	/** Whether a repaint or a relayout is scheduled, the camera hasn't rested, a newcomer's welcome is to end, or a chip's text is to land. */
	settling: () => boolean;
	nodes: () => number;
	/** Redraws the active node's glow, and returns whether it changed. */
	updateHighlight: () => boolean;
	/** Applies the focus the scene holds. */
	applyFocus: () => void;
	/** The marks stopped moving: selects the labels the resting picture enlarges. */
	marksRest: () => void;
	/** Re-asserts the canvas's size and pick bounds. */
	checkCanvasGeometry: () => void;
	/** Runs the scene's frame jobs for one frame. */
	runFrameJobs: () => void;
};

export class DrawingGate {
	/** A monotonic frame counter. */
	#frame = 0;
	/** The frame up to which a discrete change keeps the scene drawing, and what set it, named while its grace lasts. */
	#dirtyUntil = 0;
	#dirtyCause: TWakeCause = "data";
	/** When the active node's glow was last drawn. The breath runs on BREATH_MS, not on frames. */
	#lastBreathAt = 0;
	/** The regulator of decorative motion, on what a frame takes. */
	readonly #regulation = newRegulationState();
	/** Why the scene draws now, since when and which frame, and how many changes woke it since. */
	#drawingFor: { reason: TDrawingReason; since: number; frame: number; wakes: number } = { reason: "rest", since: 0, frame: 0, wakes: 0 };
	/** Set when the focus changes or a settle rebuilt the visuals: the gate keeps the scene drawing until the layout rests and the focus is applied. */
	#focusDirty = false;
	/** Whether the marks moved since they last came to rest. */
	#marksMoved = true;

	constructor(private readonly deps: TDrawingGateDeps) {}

	/** Whether decorative motion (the breath, a newcomer's grow-in, particles on fresh links) may run: not while the regulator rests it, since a frame then takes longer than decoration may. */
	get decorating(): boolean {
		return !this.#regulation.resting;
	}

	/** Wakes the scene for the next `grace` frames, so a discrete change is drawn rather than slept through, and names what woke it. A motion keeps the scene drawing on its own. */
	markDirty(cause: TWakeCause, grace?: number): void {
		this.#drawingFor.wakes++;
		if (MOVES_MARKS.has(cause)) this.#marksMoved = true;
		this.deps.busy(true); // a reader waiting for the rest after a change waits for the change to be drawn
		const until = this.#frame + (grace === undefined ? DIRTY_GRACE_FRAMES : grace);
		if (until < this.#dirtyUntil) return;
		this.#dirtyUntil = until;
		this.#dirtyCause = cause;
	}

	/** Requests that the focus is applied once the layout is at rest and the node visuals exist, and keeps the scene awake until it is. */
	requestFocusAtRest(): void {
		this.#focusDirty = true;
		this.markDirty("focus");
	}

	/** Has the breath take the glows a change of focus set on the next tick, so the change is drawn with its glow in one wake. */
	redrawBreath(): void {
		this.#lastBreathAt = 0;
	}

	/** Records one measured frame time for actuality, keeps it in the window, and evaluates it against the breath's limit. A signal is acted on at the next beat and recorded. */
	#regulate(timeMs: number, now: number, drew: { calls: number }): void {
		recordFrameTime(this.#regulation, timeMs, DEFAULT_REGULATION_THRESHOLDS.windowSamples);
		recordViewBlip(this.deps.host, GRAPH_FRAME_BLIP, timeMs, { drawCalls: drew.calls, nodes: this.deps.nodes() });
		const signal = evaluateRegulation(this.#regulation, DEFAULT_REGULATION_THRESHOLDS, now);
		if (!signal) return;
		recordViewBlip(this.deps.host, GRAPH_REGULATION_BLIP, signal.frameTimeMs, { signal: signal.kind, share: signal.share });
		this.#lastBreathAt = 0; // the next tick redraws the glow in its new state
	}

	/** Why the gate draws on tick `frame`: a motion in progress, a focus still to apply, or a discrete change within its grace, named by its cause. Rest where these don't hold. */
	#reason(frame: number): TDrawingReason {
		if (this.deps.dragging()) return "drag";
		if (this.deps.tweening()) return "tween";
		if (!this.deps.engineFrozen()) return "settle";
		if (this.deps.magnifying()) return "magnify";
		if (this.#focusDirty || this.deps.lighting()) return "focus";
		if (this.deps.offscreenMoving()) return "offscreen";
		return frame < this.#dirtyUntil ? this.#dirtyCause : "rest";
	}

	/** Records how long the last reason to draw lasted when the reason changes, so a page's drawing time divides by reason. */
	#recordReason(reason: TDrawingReason, now: number): void {
		const was = this.#drawingFor;
		if (reason === was.reason) return;
		recordViewBlip(this.deps.host, GRAPH_DRAWING_BLIP, now - was.since, { reason, was: was.reason, frames: this.#frame - was.frame, wakes: was.wakes });
		this.#drawingFor = { reason, since: now, frame: this.#frame, wakes: 0 };
	}

	/** Runs the gate: each frame it polls the canvas geometry and the frame time, breathes the active glow, and runs the frame jobs while the scene has a reason to draw. */
	start(renderer: () => { info?: { render?: { calls: number } } } | undefined, drawing: TGraphFrameLoop, frameTime: TGraphFrameTime): void {
		const { clock } = this.deps;
		const tick = () => {
			this.#frame++;
			const now = clock.now();
			// A wake detector, not a render job: the canvas can move without resizing, which the observers don't catch, so this poll runs while the scene is paused.
			if (this.#frame % CANVAS_GEOMETRY_EVERY === 0) this.deps.checkCanvasGeometry();
			const frameTimeMs = frameTime.poll();
			if (frameTimeMs !== undefined) {
				const drew = renderer()?.info?.render;
				if (!drew) throw new Error("a frame's time was measured, but the scene has no renderer to report what the frame drew");
				this.#regulate(frameTimeMs, now, drew);
			}
			// The active node's breath runs on wall time, as a job's countdown only advances while the scene draws. While the regulator rests the breath, the glow is drawn once and held.
			if (now - this.#lastBreathAt >= BREATH_MS) {
				this.#lastBreathAt = now;
				if (this.deps.updateHighlight()) this.markDirty("breath", 1);
			}
			// A pending focus keeps the scene awake until the layout is at rest and the node visuals are built.
			if (MOVES_MARKS.has(this.#reason(this.#frame))) this.#marksMoved = true;
			else if (this.#marksMoved && this.#reason(this.#frame) === "rest") {
				this.#marksMoved = false;
				this.deps.marksRest();
			}
			const reason = this.#reason(this.#frame);
			this.#recordReason(reason, now);
			this.deps.busy(reason !== "rest" || this.deps.settling());
			const active = reason !== "rest";
			drawing.moving(active);
			if (active) {
				if (this.#focusDirty && this.deps.engineFrozen()) {
					this.deps.applyFocus();
					this.#focusDirty = false;
				}
				this.deps.runFrameJobs();
			}
			clock.frame(tick);
		};
		clock.frame(tick);
	}
}
