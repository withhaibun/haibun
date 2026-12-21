/**
 * Reads the digest of the lines the backgrounds of a config's bases expand to, through the task `expanded-backgrounds-task.ts` runs, in a
 * worker that runs that task alone and ends with it, so the backgrounds of one config load apart from those of every other and from the
 * modules this process holds. At most `MAX_AT_ONCE` such workers run at once, and a read past that waits for one to end.
 */
import * as z from "zod";
import { siblingModule, type TWorkerTask } from "../../workers/domains/worker-task.js";
import { piscinaPool, POOL_MODE } from "../../workers/adapters/piscina-pool.js";
import { ExpandedBackgroundsInputSchema, ExpandedBackgroundsOutputSchema, type TExpandedBackgroundsInput } from "./expanded-backgrounds-task.js";

const EXPANDED_BACKGROUNDS_TASK: TWorkerTask<TExpandedBackgroundsInput, z.infer<typeof ExpandedBackgroundsOutputSchema>> = {
	name: "the lines a config's backgrounds expand to",
	module: siblingModule(import.meta.url, "expanded-backgrounds-task"),
	input: ExpandedBackgroundsInputSchema,
	output: ExpandedBackgroundsOutputSchema,
};

/** The most workers that load backgrounds at once. */
const MAX_AT_ONCE = 4;
let running = 0;
const waiting: (() => void)[] = [];

/** Returns the digest of the lines the backgrounds of `input`'s bases expand to under its module options and environment. Throws where a
 *  background doesn't load, as a run of the config would. */
export async function expandedBackgrounds(input: TExpandedBackgroundsInput): Promise<string> {
	if (running >= MAX_AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
	else running += 1;
	const pool = piscinaPool(0, POOL_MODE.queued);
	try {
		return (await pool.run(EXPANDED_BACKGROUNDS_TASK, input)).digest;
	} finally {
		await pool.close();
		// A waiting read takes this one's place, so the count holds until none waits.
		const next = waiting.shift();
		if (next === undefined) running -= 1;
		else next();
	}
}
