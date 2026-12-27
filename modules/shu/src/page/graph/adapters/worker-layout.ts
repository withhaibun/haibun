/** Places a graph in a worker, so the page draws, scrolls and takes a press while the layout is computed. */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import type { TLayoutInput, TPlaces } from "../domains/layout.js";
import type { IGraphLayout } from "../ports.js";
import { workerSource } from "./layout.worker-source.js";

type TWaiting = { resolve: (places: TPlaces) => void; reject: (cause: Error) => void };

export class WorkerLayout implements IGraphLayout {
	#worker: Worker | undefined;
	/** The placements requested and not returned yet, in the order the worker computes them. */
	#waiting: TWaiting[] = [];

	place(input: TLayoutInput): Promise<TPlaces> {
		this.#worker ??= this.#started();
		this.#worker.postMessage(
			input,
			Object.values(input).flatMap((array) => (typeof array === "boolean" ? [] : [array.buffer])),
		);
		return new Promise((resolve, reject) => void this.#waiting.push({ resolve, reject }));
	}

	#started(): Worker {
		const at = URL.createObjectURL(new Blob([workerSource()], { type: MEDIA_TYPE.javascript }));
		const worker = new Worker(at);
		URL.revokeObjectURL(at);
		worker.addEventListener("message", ({ data }: MessageEvent<TPlaces>) => this.#waiting.shift()?.resolve(data));
		worker.addEventListener("error", ({ message }) => {
			const waiting = this.#waiting;
			this.dispose();
			for (const { reject } of waiting) reject(new Error(`the graph's layout failed in its worker: ${message}`));
		});
		return worker;
	}

	/** Ends the worker, and with it each placement not returned yet. */
	dispose(): void {
		this.#worker?.terminate();
		this.#worker = undefined;
		this.#waiting = [];
	}
}
