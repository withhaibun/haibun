/**
 * The ports and lanes of a suite, a JSON file whose `configs` lists configs in the order they run, each a directory that holds its
 * config.json or a config's .json file, by its path from the suite's directory. A suite is the one place that selects configs, so a config
 * that needs a service or a model runs where a person names it, and a suite that CI runs leaves it out. Core's `records/domains/suite.ts`
 * declares the suite's schema.
 */
import { OPTION_DRY_RUN } from "@haibun/core/run-policy/domains/run-policy.js";

/** Whether a command line rehearses: it runs no feature, so it writes nothing, opens no port and starts no browser. */
export const rehearses = (args: readonly string[]): boolean => args.includes(OPTION_DRY_RUN) || args.includes(OPTION_LIST);

/** The option that prints a suite's configs as a JSON array in place of running them, which a CI matrix reads. */
export const OPTION_LIST = "--list";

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
