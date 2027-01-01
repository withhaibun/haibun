/** The files of the updates of core's records, which each stepper that declares one of them names in its concerns: those of the staleness engine's records, and those of a Body, of a step and of a feature's test case. */
import { siblingModule } from "../../workers/domains/worker-task.js";

export const QUEUE_UPDATES: readonly string[] = [
	"../updates/refused-party",
	"../updates/unread-correction",
	"../updates/limit-visibility",
	"../updates/stated-remedies",
	"../updates/refused-step",
].map((file) => siblingModule(import.meta.url, file).href);
export const RECORD_UPDATES: readonly string[] = [
	"../updates/access-level-names",
	"../updates/part-ids",
	"../updates/outside-activities",
	"../updates/step-request",
	"../updates/feature-traces",
	"../updates/reached-types",
	"../updates/feature-tests",
].map((file) => siblingModule(import.meta.url, file).href);
