/**
 * The composition root of the records area: the ports of the read of task states over the world's store, which reads at the call in
 * force and reads whether a flagged record was written again as the instance (`staleInvalidations`).
 */
import type { TWorld } from "../actuality/domains/world.js";
import { runReadingAsTheInstance } from "../domains/capability-context.js";
import type { TTaskStatesPorts } from "./pipelines/task-states.js";

/** The ports of the read of task states over the store of `world`. */
export const taskStatesPorts = (world: TWorld): TTaskStatesPorts => ({ store: world.shared.getStore(), domains: world.domains, asInstance: runReadingAsTheInstance });
