/** Places a graph in a worker, so the page draws, scrolls and takes a press while the layout is computed. */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { refusalError } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { isSupersededLayout, SupersededLayoutError, type TLayoutInput, type TLayoutResult, type TLayoutWorkerRequest, type TLayoutWorkerResponse } from "../domains/layout.js";
import type { IGraphLayout } from "../ports.js";
import { workerSource } from "./layout.worker-source.js";

export { isSupersededLayout, SupersededLayoutError };

/** The issue of a view whose layout failed in its worker. */
export const LAYOUT_FAILED = "layout-failed";

const failed = (message: string): Error => refusalError(fieldRefusal("viewType", LAYOUT_FAILED), message);

type TActive = { id: number; resolve: (result: TLayoutResult) => void; reject: (cause: Error) => void };

/** One worker computes the placements. A job has no time limit: a newer request or `dispose` ends it with its worker, which takes no message while it computes, and an answer is taken only by the id of its
 *  request. */
export class WorkerLayout implements IGraphLayout {
	#worker: Worker | undefined;
	#active: TActive | undefined;
	#sent = 0;

	place(input: TLayoutInput): Promise<TLayoutResult> {
		if (this.#active !== undefined) this.dispose();
		const worker = (this.#worker ??= this.#started());
		const transfer = input.kind === "force" ? Object.values(input).flatMap((v) => (ArrayBuffer.isView(v) ? [v.buffer] : [])) : [];
		const request: TLayoutWorkerRequest = { id: ++this.#sent, input };
		return new Promise((resolve, reject) => {
			this.#active = { id: request.id, resolve, reject };
			worker.postMessage(request, transfer);
		});
	}

	#end(finish: (active: TActive) => void): void {
		const active = this.#active;
		if (active === undefined) return;
		this.#active = undefined;
		finish(active);
	}

	/** Ends the worker, and the job it computes with `cause`. */
	#stop(cause: Error): void {
		this.#worker?.terminate();
		this.#worker = undefined;
		this.#end(({ reject }) => reject(cause));
	}

	#started(): Worker {
		const at = URL.createObjectURL(new Blob([workerSource()], { type: MEDIA_TYPE.javascript }));
		const worker = new Worker(at);
		URL.revokeObjectURL(at);
		worker.addEventListener("message", ({ data }: MessageEvent<TLayoutWorkerResponse>) => {
			if (data.id !== this.#active?.id) return;
			this.#end(({ resolve, reject }) => (data.ok ? resolve(data.result) : reject(failed(data.error))));
		});
		worker.addEventListener("error", ({ message }) => this.#stop(failed(message)));
		return worker;
	}

	/** Ends the worker, and with it any placement not returned yet. */
	dispose(): void {
		this.#stop(new SupersededLayoutError());
	}
}
