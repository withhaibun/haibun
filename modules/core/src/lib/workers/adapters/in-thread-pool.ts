/**
 * A worker pool that runs each task in its caller's thread, over the same channel and the same task module a worker runs, so a
 * test proves through a task without starting a thread. A worker holds one instance of a task's module, whose state its next task
 * reuses; this pool holds an instance of the module for each task that runs at once, as a worker would, so a task started within
 * another's effect doesn't share its state.
 */
import * as z from "zod";
import type { TPerformEffect, TWorkerTask } from "../domains/worker-task.js";
import type { IWorkerPool } from "../ports.js";
import type { runOverChannel } from "./piscina-pool.js";

/** A task module's export, which `runTask` builds. */
const TaskModuleSchema = z.object({ default: z.custom<(port: unknown) => Promise<unknown>>((value) => typeof value === "function") });

/** Returns a pool that runs each task in the caller's thread over `overChannel`, the channel a worker pool runs a task over. */
export function inThreadPool(overChannel: typeof runOverChannel): IWorkerPool {
	// The instances of the task modules that run a task now, by slot; an ended task frees its slot for the next.
	const busy = new Set<number>();
	return {
		threads: () => 0,
		close: () => Promise.resolve(),
		run: async <I, O>(task: TWorkerTask<I, O>, input: I, perform?: TPerformEffect): Promise<O> => {
			let slot = 0;
			while (busy.has(slot)) slot += 1;
			busy.add(slot);
			try {
				const instance = new URL(task.module);
				instance.searchParams.set("instance", String(slot));
				const { default: run } = TaskModuleSchema.parse(await import(instance.href));
				return await overChannel(task, input, perform, run);
			} finally {
				busy.delete(slot);
			}
		},
	};
}
