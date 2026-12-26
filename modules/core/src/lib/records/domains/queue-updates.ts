/** The files of the updates of the staleness engine's records, which each stepper that declares one of them names in its concerns. */
import { siblingModule } from "../../workers/domains/worker-task.js";

export const QUEUE_UPDATES: readonly string[] = [siblingModule(import.meta.url, "../updates/refused-party").href];
