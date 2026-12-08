/**
 * The sources a config's features can read, as a task of the worker pool, so reading them doesn't hold the event loop of the process that
 * requests them. A worker walks the imports of the steppers a config lists as `sourceReach` does, and returns the reach as lists. The module
 * imports each package by its build, as a task's module does, and reads only what its input names.
 */
import * as z from "zod";
import { sourceReach } from "@haibun/core/lib/adapters/dependency-state.js";
import { runTask } from "@haibun/core/lib/workers/adapters/run-task.js";

/** The steppers a config lists, as `stepperSources` reads them, its bases, and the directory its relative paths resolve against. */
export const SourceReachInputSchema = z.object({
	steppers: z.array(z.object({ key: z.string(), entry: z.string(), pages: z.boolean() })),
	bases: z.array(z.string()),
	cwd: z.string(),
});
/** The files each listed stepper reaches by its key, and the files the bases reach. */
export const SourceReachOutputSchema = z.object({ steppers: z.record(z.string(), z.array(z.string())), bases: z.array(z.string()) });

export default runTask(SourceReachInputSchema, ({ steppers, bases, cwd }) => {
	const reach = sourceReach(steppers, bases, cwd);
	return Promise.resolve({ steppers: Object.fromEntries([...reach.steppers].map(([key, files]) => [key, [...files]])), bases: [...reach.bases] });
});
