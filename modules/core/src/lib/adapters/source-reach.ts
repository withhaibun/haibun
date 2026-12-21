/**
 * Reads the sources a config's features can read in a worker of the pool, through the task `source-reach-task.ts` runs, so a process that
 * reads the sources of many configs reads them at once and none holds its event loop. The result is `sourceReach`'s.
 */
import type { TSpecl } from "../actuality/domains/actuality.js";
import { siblingModule, type TWorkerTask } from "../workers/domains/worker-task.js";
import type { IWorkerPool } from "../workers/ports.js";
import { stepperSources, type TSourceReach } from "./dependency-state.js";
import { SourceReachInputSchema, SourceReachOutputSchema } from "./source-reach-task.js";
import * as z from "zod";

const SOURCE_REACH_TASK: TWorkerTask<z.infer<typeof SourceReachInputSchema>, z.infer<typeof SourceReachOutputSchema>> = {
	name: "the sources a config reads",
	module: siblingModule(import.meta.url, "source-reach-task"),
	input: SourceReachInputSchema,
	output: SourceReachOutputSchema,
};

/** Returns what `specl`'s features can read of its sources, as `stepperSources` and `sourceReach` read it, with the walk of the imports in a worker of `pool`. The steppers load in this process, which loads each once. */
export async function sourceReachIn(pool: IWorkerPool, specl: Pick<TSpecl, "steppers">, bases: readonly string[], cwd: string): Promise<TSourceReach> {
	const reach = await pool.run(SOURCE_REACH_TASK, { steppers: await stepperSources(specl, cwd), bases: [...bases], cwd });
	const held = (reached: Record<string, string[]>) => new Map(Object.entries(reached).map(([key, files]) => [key, new Set(files)]));
	return {
		steppers: held(reach.steppers),
		bases: new Set(reach.bases),
		features: held(reach.features),
		backgrounds: new Set(reach.backgrounds),
		bundles: held(reach.bundles),
		served: new Map(Object.entries(reach.served)),
	};
}
