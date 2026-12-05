/**
 * A suite: a JSON file whose `configs` lists configs in the order they run, each a directory that holds its config.json or a
 * config's .json file, by its path from the suite's directory, and whose `records` states the store its supervisor writes. A suite
 * is the one place that selects configs, so a config that needs a service or a model runs where a person names it, and a suite that
 * CI runs leaves it out.
 */
import * as z from "zod";

/** The option that prints a suite's configs as a JSON array in place of running them, which a CI matrix reads. */
export const OPTION_LIST = "--list";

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

/** The configs of a suite that run one after another, in the order the suite lists them, the ports they open, and the directories
 *  their configs state they write beside their own (`writes`), such as a test group a feature runs. A suite runs its lanes at once.
 *  The configs of one directory share their actualities file and their captures, and a later one can read what an earlier one
 *  wrote, so they form one lane. */
export type TLane = { configs: string[]; ports: readonly number[]; writes: readonly string[] };

/** How far above a stated port a config's features listen. A feature derives the ports of the instances and the containers it starts
 *  from its own port, up to 20 above it (a federation's peer instances and their containers). */
export const DERIVED_PORT_SPAN = 21;

/** Whether two lanes can open one port or write one directory, so they run one after the other. */
export const lanesCollide = (a: TLane, b: TLane): boolean =>
	a.ports.some((port) => b.ports.some((other) => Math.abs(port - other) < DERIVED_PORT_SPAN)) || a.writes.some((written) => b.writes.includes(written));
