/**
 * A suite's run: `haibun-cli suite.json [filter]` runs each config the suite lists, each a run its supervisor starts in a process of its
 * own with the command's feature filter and options. Configs whose ports differ by more than the derived span run at once, and the configs of one directory run in
 * the order the suite lists them. Configs don't share a store, so a config reads another's result only through a waypoint's proof, and
 * after a config fails the configs of other directories still run, while the later configs of its directory, which share its files, don't.
 * `--list` prints the configs instead.
 */
import path from "node:path";
import * as z from "zod";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { CLI } from "../domains/help.js";
import { SUITE_KEY, SuiteSchema, type TSuiteRecords } from "@haibun/core/lib/records/domains/suite.js";
import { lanesCollide, OPTION_LIST, rehearses, type TLane } from "../domains/suite.js";
import type { TCliPorts, TConfigFiles, TSuiteRun } from "../ports.js";
import { configFileFrom, getConfigFromBase, locatedBases, namedConfig } from "./specl.js";
import { staysAfterActuality } from "@haibun/core/lib/actuality/derivations/actuality-end.js";
import { STAY } from "@haibun/core/lib/domains/protocol.js";
import { getDefaultOptions } from "@haibun/core/lib/domains/util.js";
import { processBaseEnvToOptionsAndErrors } from "../domains/base-options.js";
import { offsetPorts } from "../domains/listening-ports.js";

/** A suite as a run reads it: each config it lists and the file of its records' store, each by its path from the working directory, and the
 *  most quads that store holds. */
export type TSuiteRead = { configs: string[]; records: TSuiteRecords };

/** Returns the suite `file` states, or undefined where `file` is a config: a file that isn't JSON, or a JSON file without a `configs` key.
 *  Throws where the file doesn't parse, where it doesn't state its configs and records as SuiteSchema states, or where a listed path
 *  doesn't name a config. */
export function suiteOf(file: string, fs: TConfigFiles): TSuiteRead | undefined {
	if (!file.endsWith(".json")) return undefined;
	let read: unknown;
	try {
		read = JSON.parse(String(fs.readFileSync(file, "utf-8")));
	} catch (e) {
		throw new Error(`${file} doesn't parse as JSON: ${errorDetail(e)}. Correct it.`);
	}
	if (typeof read !== "object" || read === null || !Object.hasOwn(read, SUITE_KEY)) return undefined;
	const parsed = SuiteSchema.safeParse(read);
	if (!parsed.success) throw new Error(`the suite ${file} states "${SUITE_KEY}", and doesn't state a suite as its schema does: ${z.prettifyError(parsed.error)}`);
	const configs = parsed.data.configs.map((config) => path.join(path.dirname(file), config));
	const unnamed = configs.filter((config) => namedConfig(config, fs) === undefined);
	if (unnamed.length > 0) throw new Error(`the suite ${file} lists ${unnamed.join(", ")}, which doesn't name a config: name a directory with config.json, or a .json config.`);
	const { store, quads } = parsed.data.records;
	return { configs, records: { store: path.join(path.dirname(file), store), quads } };
}

/** Returns each config of a rehearsal as a lane of its own. A rehearsal opens no port and writes no file, so no config waits for another, and
 *  loading the steppers to read their ports is left out. */
const rehearsalLanes = (configs: readonly string[]): TLane[] => configs.map((config) => ({ configs: [config], ports: [], writes: [] }));

/** Returns each directory's configs as a lane, in the order the suite lists them, with the ports they listen on: each port option that
 *  the steppers of a config, or of a config under its directory such as an instance its features launch, declare, as the environment or
 *  the config states it, or, for a config the suite lists, the port the stepper opens where the option is unset. Throws where a port option doesn't state a port. */
function lanesOf(configs: readonly string[], env: NodeJS.ProcessEnv, { fs, suite }: Pick<TCliPorts, "fs" | "suite">): Promise<TLane[]> {
	const byDirectory = new Map<string, string[]>();
	for (const config of configs) {
		const directory = path.dirname(configFileFrom([config], fs));
		const held = byDirectory.get(directory);
		if (held === undefined) byDirectory.set(directory, [config]);
		else held.push(config);
	}
	return Promise.all(
		[...byDirectory].map(async ([directory, laneConfigs]) => {
			const listed = laneConfigs.map((config) => configFileFrom([config], fs));
			const instances = configsUnder(directory, fs).filter((file) => !listed.includes(file));
			const ports = await Promise.all(
				[...listed.map((file) => ({ file, launched: false })), ...instances.map((file) => ({ file, launched: true }))].map(async ({ file, launched }) => {
					const { steppers, moduleOptions } = getConfigFromBase([file], fs);
					// A feature launches an instance with the ports it derives from its own, so an instance's unset port isn't its stepper's.
					const declared = (await suite.portOptions(steppers)).map((port) => (launched ? { option: port.option } : port));
					const stated = Object.fromEntries(
						declared.flatMap(({ option }) => {
							const value = env[option] ?? moduleOptions?.[option];
							return value === undefined ? [] : [[option, value]];
						}),
					);
					const opened = offsetPorts(stated, declared, 0);
					return declared.flatMap(({ option }) => (opened[option] === undefined ? [] : [Number(opened[option])]));
				}),
			);
			// The directories the lane's configs state they write, by their paths, so two configs that name one directory differently collide.
			const writes = listed.flatMap((file) => {
				const stated = getConfigFromBase([file], fs).writes;
				return stated === undefined ? [] : locatedBases(stated, fs, directory).map((written) => path.resolve(directory, written));
			});
			return { configs: laneConfigs, ports: ports.flat(), writes };
		}),
	);
}

/** The directories a search for configs doesn't enter: installed packages, builds and captures. */
const NOT_CONFIGS = new Set(["node_modules", "build", "capture"]);
/** A config's file, by its name. */
const CONFIG_FILE = /^config.*\.json$/;
/** Each config file in the directories under `directory`. */
const configsUnder = (directory: string, fs: TConfigFiles): string[] =>
	fs
		.readdirSync(directory, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && !NOT_CONFIGS.has(entry.name))
		.flatMap((entry) => {
			const under = path.join(directory, entry.name);
			return [
				...fs
					.readdirSync(under)
					.filter((name) => CONFIG_FILE.test(String(name)))
					.map((name) => path.join(under, String(name))),
				...configsUnder(under, fs),
			];
		});

/** Runs a lane's configs one after another as `haibun-cli config` with `rest`, and returns the first that fails with its code. The lane's
 *  later configs may read the files it wrote, so they don't run, and each is reported. */
async function runLane(suite: string, lane: TLane, rest: readonly string[], cwd: string, run: TSuiteRun): Promise<{ config: string; code: number } | undefined> {
	for (const [at, config] of lane.configs.entries()) {
		console.info(`\n${suite}: ${config}`);
		const code = await run([config, ...rest], cwd, `[${config}]`);
		if (code === 0) continue;
		for (const later of lane.configs.slice(at + 1)) console.error(`\n${suite}: ${later} doesn't run: it shares the files of ${config}, which failed.`);
		return { config, code };
	}
	return undefined;
}

/** Runs each config of the suite `suite` names as `haibun-cli config` with the other words and options of `args`, from `cwd`, the
 *  starting directory of the command, each through `run`. The suite's lanes run at once, as many as the host's processors hold, where their ports differ
 *  by more than the derived span, and each lane runs its configs in the order the suite lists them. After a config fails, the other lanes
 *  still run, and the suite returns the code of the first that failed once every lane ends. Returns 0 where each passes. With `--list`, it
 *  prints the configs as a JSON array in place of running them. */
export async function runSuite(
	suite: string,
	configs: readonly string[],
	args: readonly string[],
	cwd: string,
	env: NodeJS.ProcessEnv,
	ports: Pick<TCliPorts, "fs" | "suite">,
	run: TSuiteRun,
): Promise<number> {
	if (args.includes(OPTION_LIST)) {
		console.info(JSON.stringify(configs));
		return 0;
	}
	const named = args.indexOf(suite);
	const rest = args.filter((_, at) => at !== named);
	// X-DECISION: a rehearsal's configs run at once, as many as the host has processors, since it opens no port, browser or file.
	const rehearsal = rehearses(args);
	const waiting = rehearsal ? rehearsalLanes(configs) : await lanesOf(configs, env, ports);
	const concurrency = rehearsal ? ports.suite.rehearsalConcurrency : ports.suite.concurrency;
	const running = new Map<TLane, Promise<void>>();
	const failed: { config: string; code: number }[] = [];
	while (running.size > 0 || waiting.length > 0) {
		for (const lane of [...waiting]) {
			if (running.size >= concurrency || [...running.keys()].some((other) => lanesCollide(lane, other))) continue;
			waiting.splice(waiting.indexOf(lane), 1);
			running.set(
				lane,
				runLane(suite, lane, rest, cwd, run).then((ended) => {
					if (ended !== undefined) failed.push(ended);
					running.delete(lane);
				}),
			);
		}
		await Promise.race(running.values());
	}
	for (const { config, code } of failed) console.error(`\n${suite}: ${config} ended with ${code}. Fix it, then run: ${CLI} ${config}`);
	const [first] = failed;
	if (first !== undefined) return first.code;
	console.info(`\n${suite}: each of ${configs.length} configs passed.`);
	return 0;
}

/** Returns the config file of each config the suite `file` lists, by its path from the working directory, as a run reads it. Throws
 *  where `file` isn't a suite. */
export function suiteConfigFiles(file: string, fs: TConfigFiles): string[] {
	const suite = suiteOf(file, fs);
	if (suite === undefined) throw new Error(`${file} isn't a suite: it doesn't state "${SUITE_KEY}". Name a suite.`);
	return suite.configs.map((config) => configFileFrom([config], fs));
}

/** Whether the supervisor of a suite keeps serving once the suite's configs end, as `HAIBUN_STAY` in the environment `shell` states for
 *  a config: always, or after a failure of one of them (`ok` is false). */
export const suiteStays = (shell: NodeJS.ProcessEnv, ok: boolean): boolean => staysAfterActuality(processBaseEnvToOptionsAndErrors(shell, getDefaultOptions()).options[STAY], ok);
