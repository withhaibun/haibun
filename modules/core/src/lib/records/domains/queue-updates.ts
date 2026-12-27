/** The files of the updates of core's records, which each stepper that declares one of them names in its concerns: those of the staleness engine's records, and those of a Body and of a step. */
import { siblingModule } from "../../workers/domains/worker-task.js";

export const QUEUE_UPDATES: readonly string[] = ["../updates/refused-party", "../updates/unread-correction"].map((file) => siblingModule(import.meta.url, file).href);
export const RECORD_UPDATES: readonly string[] = ["../updates/part-ids", "../updates/outside-activities", "../updates/step-request", "../updates/feature-traces"].map(
	(file) => siblingModule(import.meta.url, file).href,
);
