/**
 * What a scene element runs on, built for one scene: the engine that paces its graph, the frame scheduler, the layout
 * tween and the data pipeline, the scene's clock, and the page's frame loop and frame timing. The scene is a view,
 * which reads machines, pipelines and ports through this controller alone (CA3D3, CA3D5).
 */
import { EFFECT_MS, easeInOutCubic } from "../domains/effects.js";
import { reportFailure } from "../../controllers/client-log-controller.js";
import { pageClock } from "../../root.js";
import { graphEngine, graphFrameLoop, graphFrameTime, graphLayout } from "../root.js";
import { FrameScheduler } from "../machines/frame-scheduler.js";
import { LightTween } from "../machines/light-tween.js";
import { LayoutTween } from "../machines/layout-tween.js";
import { DataPipeline, type DataPipelineDeps } from "../pipelines/data-pipeline.js";
import type { TClock } from "../../ports.js";
import type { IGraphLayout, TGraphEngine, TGraphFrameLoop, TGraphFrameTime } from "../ports.js";
import type { TAframeScene } from "../adapters/frame-loop.js";
import type { TFenceGl } from "../adapters/frame-time.js";

export class SceneController {
	readonly engine: TGraphEngine = graphEngine();
	readonly layout: IGraphLayout = graphLayout();
	readonly frame = new FrameScheduler((name, err) => reportFailure("polymorphic-frame", `the frame job "${name}" failed and is disabled`, err));
	readonly tween = new LayoutTween(EFFECT_MS.move, easeInOutCubic);

	/** The light of the marks: what dims, comes and goes eases by it. It tells the reader what changes, as the glide of a layout does, so it isn't the
	 *  decoration that the regulator rests. */
	readonly light = new LightTween(
		() => this.clock.now(),
		() => !this.reducedMotion(),
	);

	#ended = false;

	constructor(readonly reducedMotion: () => boolean) {}

	/** The scene's clock: the page's clock, whose timers and frames call back only before the scene ends. A frame in progress can request the
	 *  next frame as the scene ends, and that frame doesn't call its callback. */
	readonly clock: TClock = {
		now: () => pageClock().now(),
		elapsed: () => pageClock().elapsed(),
		after: (ms, fn) => pageClock().after(ms, this.#beforeEnd(fn)),
		frame: (fn) => pageClock().frame(this.#beforeEnd(fn)),
	};

	/** Whether the scene ended. */
	get ended(): boolean {
		return this.#ended;
	}

	/** The scene ended: each timer and frame it requested, before or after, doesn't call back. */
	end(): void {
		this.#ended = true;
	}

	/** Returns `fn` as a call that calls it before the scene ends. */
	#beforeEnd(fn: () => void): () => void {
		return () => {
			if (!this.#ended) fn();
		};
	}

	/** The scene's data pipeline, which turns the visible model into the nodes and links the scene draws. */
	pipeline(deps: DataPipelineDeps): DataPipeline {
		return new DataPipeline(deps);
	}

	/** The gate that runs the scene's render loop while something moves; `afterDraw` follows each drawn frame. */
	frameLoop(scene: TAframeScene, afterDraw: () => void): TGraphFrameLoop {
		return graphFrameLoop(scene, afterDraw);
	}

	/** What a drawn frame takes the renderer, read from the scene's WebGL context once its renderer exists. */
	frameTime(webgl: () => TFenceGl | undefined, windowSamples: number): TGraphFrameTime {
		return graphFrameTime(webgl, windowSamples, () => pageClock().elapsed());
	}
}
