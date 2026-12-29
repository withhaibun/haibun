/** Places a graph in a worker, so the page draws, scrolls and takes a press while the layout is computed. */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { isSupersededLayout, SupersededLayoutError, type TLayoutInput, type TLayoutResult, type TLayoutWorkerResponse } from "../domains/layout.js";
import type { IGraphLayout } from "../ports.js";
import { workerSource } from "./layout.worker-source.js";

export { isSupersededLayout, SupersededLayoutError };

/** Maximum time a single worker layout job may run before being terminated. */
const LAYOUT_TIMEOUT_MS = 12_000;

/** The refusal for a layout job that fails inside the layout worker. */
export const workerLayoutFailedRefusal = (message: string): string => `the graph's layout failed in its worker: ${message}`;

type TActive = { resolve: (result: TLayoutResult) => void; reject: (cause: Error) => void; timer: ReturnType<typeof setTimeout> };

export class WorkerLayout implements IGraphLayout {
	#worker: Worker | undefined;
	/** At most one in-flight placement; newer requests supersede and terminate any earlier job. */
	#active: TActive | undefined;

	place(input: TLayoutInput): Promise<TLayoutResult> {
		if (this.#active !== undefined) this.#abort(new SupersededLayoutError());
		const worker = (this.#worker ??= this.#started());
		const transfer = input.kind === "force" ? Object.values(input).flatMap((v) => (ArrayBuffer.isView(v) ? [v.buffer] : [])) : [];
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#abort(new Error(`the graph's layout timed out after ${LAYOUT_TIMEOUT_MS / 1000}s`));
			}, LAYOUT_TIMEOUT_MS);
			this.#active = { resolve, reject, timer };
			worker.postMessage(input, transfer);
		});
	}

	#settle(finish: (active: TActive) => void): void {
		const active = this.#active;
		if (active === undefined) return;
		this.#active = undefined;
		clearTimeout(active.timer);
		finish(active);
	}

	#abort(cause: Error): void {
		const worker = this.#worker;
		this.#worker = undefined;
		worker?.terminate();
		this.#settle(({ reject }) => reject(cause));
	}

	#started(): Worker {
		const at = URL.createObjectURL(new Blob([workerSource()], { type: MEDIA_TYPE.javascript }));
		const worker = new Worker(at);
		URL.revokeObjectURL(at);
		worker.addEventListener("message", ({ data }: MessageEvent<TLayoutWorkerResponse>) => {
			if (data.ok) this.#settle(({ resolve }) => resolve(data.result));
			else this.#settle(({ reject }) => reject(new Error(workerLayoutFailedRefusal(data.error))));
		});
		worker.addEventListener("error", ({ message }) => {
			this.#abort(new Error(workerLayoutFailedRefusal(message)));
		});
		return worker;
	}

	/** Ends the worker, and with it any placement not returned yet. */
	dispose(): void {
		this.#abort(new SupersededLayoutError());
	}
}
