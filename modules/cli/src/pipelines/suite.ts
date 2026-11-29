/**
 * A suite's run: `haibun-cli suite.json [filter]` runs each config the suite lists in the order it lists them, each in its own
 * process with the command's feature filter and options, and stops at the first that fails. `--list` prints the configs instead.
 */
import path from "node:path";
import { z } from "zod";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { CLI } from "../domains/help.js";
import { OPTION_LIST, SUITE_KEY, SuiteSchema } from "../domains/suite.js";
import type { TCliPorts, TConfigFiles } from "../ports.js";
import { configFileFrom, namedConfig } from "./specl.js";

/** Returns the configs the suite `file` lists, each by its path from the working directory, or undefined where `file` is a config:
 *  a file that isn't JSON, or a JSON file without a `configs` key. Throws where the file doesn't parse, where its `configs` isn't a
 *  list of paths, or where a listed path doesn't name a config. */
export function suiteConfigs(file: string, fs: TConfigFiles): string[] | undefined {
	if (!file.endsWith(".json")) return undefined;
	let read: unknown;
	try {
		read = JSON.parse(String(fs.readFileSync(file, "utf-8")));
	} catch (e) {
		throw new Error(`${file} doesn't parse as JSON: ${errorDetail(e)}. Correct it.`);
	}
	if (typeof read !== "object" || read === null || !Object.hasOwn(read, SUITE_KEY)) return undefined;
	const parsed = SuiteSchema.safeParse(read);
	if (!parsed.success) throw new Error(`the suite ${file} states "${SUITE_KEY}", which isn't a list of configs: ${z.prettifyError(parsed.error)}`);
	const configs = parsed.data.configs.map((config) => path.join(path.dirname(file), config));
	const unnamed = configs.filter((config) => namedConfig(config, fs) === undefined);
	if (unnamed.length > 0) throw new Error(`the suite ${file} lists ${unnamed.join(", ")}, which doesn't name a config: name a directory with config.json, or a .json config.`);
	return configs;
}

/** Runs each config of the suite `suite` names, in the order `configs` lists them, as `haibun-cli config` with the other words and
 *  options of `args`, from `cwd`, the starting directory of the command. Returns the exit code of the first that fails, or 0 where each
 *  passes. With `--list`, it prints the configs as a JSON array in place of running them. */
export async function runSuite(suite: string, configs: readonly string[], args: readonly string[], cwd: string, { suite: runs }: Pick<TCliPorts, "suite">): Promise<number> {
	if (args.includes(OPTION_LIST)) {
		console.info(JSON.stringify(configs));
		return 0;
	}
	const named = args.indexOf(suite);
	const rest = args.filter((_, at) => at !== named);
	for (const config of configs) {
		console.info(`\n${suite}: ${config}`);
		const code = await runs.run([config, ...rest], cwd);
		if (code !== 0) {
			console.error(`\n${suite}: ${config} ended with ${code}. Fix it, then run: ${CLI} ${config}`);
			return code;
		}
	}
	console.info(`\n${suite}: each of ${configs.length} configs passed.`);
	return 0;
}

/** Returns the config file of each config the suite `file` lists, by its path from the working directory, as a run reads it. Throws
 *  where `file` isn't a suite. */
export function suiteConfigFiles(file: string, fs: TConfigFiles): string[] {
	const configs = suiteConfigs(file, fs);
	if (configs === undefined) throw new Error(`${file} isn't a suite: it doesn't state "${SUITE_KEY}". Name a suite.`);
	return configs.map((config) => configFileFrom([config], fs));
}
