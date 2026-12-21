/**
 * The lines the backgrounds of a config's bases expand to, as a task of a worker: the worker holds the module options and the environment
 * its input states, without a port offset, loads each background as a run's collector does, and returns the digest of their lines. A
 * background module reads its options as it loads, and a process keeps each module it loaded, so each task runs in a worker of its own.
 * The module imports each package by its build, as a task's module does.
 */
import * as z from "zod";
import { nodeFeatureFiles } from "@haibun/core/lib/actuality/adapters/feature-files.js";
import { holdEnvironment, holdModuleOptions } from "@haibun/core/lib/held-module-options.js";
import { backgroundLinesDigest } from "@haibun/core/lib/domains/digest.js";
import { runTask } from "@haibun/core/lib/workers/adapters/run-task.js";

/** The bases whose backgrounds a worker loads, by their absolute paths, and the module options and environment it holds as it loads them. */
export const ExpandedBackgroundsInputSchema = z.object({
	bases: z.array(z.string()),
	moduleOptions: z.record(z.string(), z.string()),
	environment: z.record(z.string(), z.string()),
});
export type TExpandedBackgroundsInput = z.infer<typeof ExpandedBackgroundsInputSchema>;
/** The digest of the lines the backgrounds expand to. */
export const ExpandedBackgroundsOutputSchema = z.object({ digest: z.string() });

export default runTask(ExpandedBackgroundsInputSchema, async ({ bases, moduleOptions, environment }) => {
	holdModuleOptions(moduleOptions);
	holdEnvironment(environment);
	return { digest: backgroundLinesDigest(await nodeFeatureFiles.backgrounds(bases, undefined)) };
});
