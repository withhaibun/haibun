/**
 * A suite's file, the store of a repository's records, and the records of a suite's runs: the file states the configs a suite runs; the
 * store, one for each repository, holds what each run of the repository's configs wrote, whether a suite's supervisor or a direct run
 * wrote it; and the records state, for each config, how each feature and waypoint of its runs ended and why each feature ran or was skipped.
 */
import * as z from "zod";
import { CauseSchema } from "../../actuality/domains/feature-trace.js";
import { EARL_LABEL, EarlOutcomeSchema } from "../../domains/earl.js";
import { SEQ_PATH_LABEL, SOURCE_VERSION_LABEL, STORE_READ_LABEL } from "../../domains/record-labels.js";

/** The key whose presence makes a JSON file a suite. Any other JSON file a command line names first is a config. */
export const SUITE_KEY = "configs";

/** The file of a repository's store of records, by its path from the repository's top. `capture/` isn't committed, so a clean checkout
 *  holds no store, and its first run of each config runs every feature. A suite's supervisor and a direct run read and write the one
 *  file, so a pass that either records is the evidence of both. */
export const RECORDS_STORE_FILE = "capture/records.sqlite";

/** The most quads a repository's store of records holds, above which it refuses a write. */
export const RECORDS_STORE_BOUND = 5_000_000;

export const SuiteSchema = z.object({ $schema: z.string().optional(), description: z.string().optional(), [SUITE_KEY]: z.array(z.string()).min(1) }).strict();

/** The types of the records a run writes to its repository's store: the EARL assertions of its features and waypoints, with their
 *  assertors, subjects, test cases and results, the records of its levels, and the sources and store keys each feature's trace used. A
 *  direct run reads the store beside its own for these types alone. */
export const RECORDS_STORE_TYPES: readonly string[] = [
	EARL_LABEL.assertion,
	EARL_LABEL.assertor,
	EARL_LABEL.testSubject,
	EARL_LABEL.testCase,
	EARL_LABEL.testResult,
	SEQ_PATH_LABEL,
	SOURCE_VERSION_LABEL,
	STORE_READ_LABEL,
];

/** A feature of a config's run: the config by its file's URL, the feature's path and name, how it ended (`untested` where a run skipped it),
 *  when its assertion was recorded, and why it ran or was skipped, null where the config's run didn't plan it. */
export const SuiteFeatureSchema = z
	.object({ config: z.string(), path: z.string(), name: z.string(), outcome: EarlOutcomeSchema, at: z.string(), cause: CauseSchema.nullable() })
	.strict();
export type TSuiteFeature = z.infer<typeof SuiteFeatureSchema>;

/** A waypoint a config's run reached: the config, the waypoint's outcome as a line states it, the outcome of its proof and when it was recorded. */
export const SuiteWaypointSchema = z.object({ config: z.string(), waypoint: z.string(), outcome: EarlOutcomeSchema, at: z.string() }).strict();
export type TSuiteWaypoint = z.infer<typeof SuiteWaypointSchema>;

/** What a suite's store holds of its runs: its configs by their file's URL, each feature of each and each waypoint it reached. */
export const SuiteRunsSchema = z.object({ configs: z.array(z.string()), features: z.array(SuiteFeatureSchema), waypoints: z.array(SuiteWaypointSchema) }).strict();
export type TSuiteRuns = z.infer<typeof SuiteRunsSchema>;
