/**
 * A suite's file and the records its supervisor writes: the file states the configs it runs and the store of their records, and the
 * records state, for each config, how each feature and waypoint of its runs ended and why each feature ran or was skipped.
 */
import * as z from "zod";
import { CauseSchema } from "../../actuality/domains/feature-trace.js";
import { EarlOutcomeSchema } from "../../domains/earl.js";
import type { TWorld } from "../../actuality/domains/world.js";
import type { IQuadStore } from "../../steps/ports.js";

/** The key whose presence makes a JSON file a suite. Any other JSON file a command line names first is a config. */
export const SUITE_KEY = "configs";

/** Where a suite's supervisor writes the records of each config's run: its store's file, by its path from the suite's directory, and the
 *  most quads the store holds, above which it refuses a write. A later suite opens the same file, so it holds what each earlier suite wrote. */
export const SuiteRecordsSchema = z.object({
	store: z.string().min(1).describe("The file of the store, by its path from the suite's directory"),
	quads: z.number().int().positive().describe("The most quads the store holds; a write above it is refused"),
});
export type TSuiteRecords = z.infer<typeof SuiteRecordsSchema>;

export const SuiteSchema = z.object({
	$schema: z.string().optional(),
	description: z.string().optional(),
	[SUITE_KEY]: z.array(z.string()).min(1),
	records: SuiteRecordsSchema.describe("Where the suite's supervisor writes the records of each config's run"),
});

/** The name the store of a suite's records is registered under in an actuality that reads it. */
export const SUITE_STORE = "suite";

/** Whether `world` opened the store of a suite's records beside its own. */
export const holdsSuiteStore = (world: TWorld): boolean => world.shared.storeNames().includes(SUITE_STORE);

/** The store of `world` that holds the records of the suite whose runs it reads: the suite's store where `world` opened one, else the
 *  actuality's own. */
export const suiteRunsStoreOf = (world: TWorld): IQuadStore => (holdsSuiteStore(world) ? world.shared.getStore(SUITE_STORE) : world.shared.getStore());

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
