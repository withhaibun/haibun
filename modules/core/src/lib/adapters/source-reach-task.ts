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
/** The files each listed stepper reaches by its key, the files the bases reach, the files each feature source reaches by its path, the files the backgrounds reach, the files of each bundle output by its key, and the keys each output file name names. */
const ReachedFilesSchema = z.record(z.string(), z.array(z.string()));
export const SourceReachOutputSchema = z.object({
	steppers: ReachedFilesSchema,
	bases: z.array(z.string()),
	features: ReachedFilesSchema,
	backgrounds: z.array(z.string()),
	bundles: ReachedFilesSchema,
	served: ReachedFilesSchema,
});

export default runTask(SourceReachInputSchema, ({ steppers, bases, cwd }) => {
	const reach = sourceReach(steppers, bases, cwd);
	const listed = (reached: ReadonlyMap<string, ReadonlySet<string>>) => Object.fromEntries([...reached].map(([key, files]) => [key, [...files]]));
	return Promise.resolve({
		steppers: listed(reach.steppers),
		bases: [...reach.bases],
		features: listed(reach.features),
		backgrounds: [...reach.backgrounds],
		bundles: listed(reach.bundles),
		served: Object.fromEntries([...reach.served].map(([name, keys]) => [name, [...keys]])),
	});
});
