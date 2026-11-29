/**
 * A suite: a JSON file whose `configs` lists configs in the order they run, each a directory that holds its config.json or a
 * config's .json file, by its path from the suite's directory. A suite is the one place that selects configs, so a config that
 * needs a service or a model runs where a person names it, and a suite that CI runs leaves it out.
 */
import { z } from "zod";

/** The option that prints a suite's configs as a JSON array in place of running them, which a CI matrix reads. */
export const OPTION_LIST = "--list";

/** The key whose presence makes a JSON file a suite. Any other JSON file a command line names first is a config. */
export const SUITE_KEY = "configs";

export const SuiteSchema = z.object({ [SUITE_KEY]: z.array(z.string()).min(1) });
