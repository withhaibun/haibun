/** The files of the updates of core's records, which each stepper that declares one of them names in its concerns: those of the staleness engine's records, and those of a Body. */
import { siblingModule } from "../../workers/domains/worker-task.js";

export const QUEUE_UPDATES: readonly string[] = [siblingModule(import.meta.url, "../updates/refused-party").href];
export const PART_UPDATES: readonly string[] = [siblingModule(import.meta.url, "../updates/part-ids").href];
