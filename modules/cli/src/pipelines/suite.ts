/**
 * A suite's run: `haibun-cli suite.json [filter]` runs each config the suite lists, each a run its supervisor starts in a process of its
 * own with the command's feature filter and options. Configs whose ports differ by more than the derived span run at once, and the configs of one directory run in
 * the order the suite lists them. A config holds the host's processors for every instance its directory declares, so a config that launches
 * several instances at once doesn't share the host with the instances of every other config, and the config that declares most starts first. Configs don't share a store, so a config reads another's result only through a waypoint's proof, and
 * after a config fails the configs of other directories still run, while the later configs of its directory, which share its files, don't.
 * `--list` prints the configs instead.
 */
import path from "node:path";
import * as z from "zod";
import { namesPackage } from "@haibun/core/lib/actuality.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { CLI } from "../domains/help.js";
import { SUITE_KEY, SuiteSchema } from "@haibun/core/lib/records/domains/suite.js";
import { laneStartCost, lanesCollide, OPTION_LIST, rehearses, startOrder, type TLane } from "../domains/suite.js";
import { lanesInOrder } from "../derivations/lane-order.js";
import type { TCliPorts, TConfigFiles, TSuiteRun } from "../ports.js";
import { ConfigReader } from "./specl.js";
import { STAY_ENV } from "../domains/run.js";
import { offsetPorts } from "../domains/listening-ports.js";
import { HeldReaders } from "@haibun/core/lib/actuality/derivations/feature-currency.js";
import { placedSaid } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** A suite as a run reads it: each config it lists, by its path from the working directory. */
export type TSuiteRead = { configs: string[] };

/** The statement that a suite's entry doesn't match the suite schema, which the message closes with the schema's problems. */
export const suiteEntryMismatch = (file: string): string => `the suite ${file} has a "${SUITE_KEY}" entry that doesn't match the suite schema`;
/** The message for a suite that lists paths which aren't configs. */
export const suiteListsNotConfig = (file: string, unnamed: readonly string[]): string =>
	`the suite ${file} lists ${unnamed.join(", ")}, which isn't a config. List a directory that contains config.json, or a .json config file.`;
/** The message for a file that isn't a suite, since it has no suite entry. */
export const notASuite = (file: string): string => `${file} isn't a suite because it has no "${SUITE_KEY}" entry. Give the path of a suite file.`;
/** The message for a config that a lane doesn't run because it shares files with a config that failed. */
export const sharesFilesRefusal = (later: string, config: string): string => `${later} wasn't run because it shares files with ${config}, which failed.`;
/** The message for a config that ended with a nonzero code, with the command that runs it again. */
export const configEndedRefusal = (config: string, code: number): string => `${config} ended with ${code}. Fix it, then run: ${CLI} ${config}`;
/** The message for a suite started to stay: a config that stays holds its lane, so the suite wouldn't end. */
export const suiteStaysRefusal = (suite: string, stay: string): string =>
	`the suite ${suite} was given ${STAY_ENV}=${stay}, but each config a suite runs ends before the next one of its directory starts. Unset ${STAY_ENV}, or give it to one config: ${STAY_ENV}=${stay} ${CLI} <config>`;

/** Returns the suite `file` states, or undefined where `file` is a config: a file that isn't JSON, or a JSON file without a `configs` key.
 *  Throws where the file doesn't parse, where it doesn't state its configs as SuiteSchema states, or where a listed path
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
	if (!parsed.success) throw new Error(`${suiteEntryMismatch(file)}: ${z.prettifyError(parsed.error)}`);
	const configs = parsed.data.configs.map((config) => path.join(path.dirname(file), config));
	const reader = new ConfigReader(fs);
	const unnamed = configs.filter((config) => reader.named(config) === undefined);
	if (unnamed.length > 0) throw new Error(suiteListsNotConfig(file, unnamed));
	return { configs };
}

/** Returns each config of a rehearsal as a lane of its own. A rehearsal opens no port, writes no file and starts no instance, so no config
 *  waits for another, and loading the steppers to read their ports is left out. */
const rehearsalLanes = (configs: readonly string[]): TLane[] => configs.map((config) => ({ configs: [config], files: [], informedBy: [], ports: [], writes: [], instances: 0 }));

/** Returns each directory's configs as a lane, in the order the suite lists them, with the ports they listen on and the instances its configs
 *  start: each port option that the steppers of a config, or of a config under its directory such as an instance its features launch, declare,
 *  as the environment or the config states it, or, for a config the suite lists, the port the stepper opens where the option is unset.
 *  Throws where a port option doesn't state a port. */
function lanesOf(configs: readonly string[], env: NodeJS.ProcessEnv, { fs, suite }: Pick<TCliPorts, "fs" | "suite">): Promise<TLane[]> {
	const byDirectory = new Map<string, string[]>();
	const reader = new ConfigReader(fs);
	for (const config of configs) {
		const directory = path.dirname(reader.fileFrom([config]));
		const held = byDirectory.get(directory);
		if (held === undefined) byDirectory.set(directory, [config]);
		else held.push(config);
	}
	return Promise.all(
		[...byDirectory].map(async ([directory, laneConfigs]) => {
			const listed = laneConfigs.map((config) => reader.fileFrom([config]));
			// Every config the directory declares besides the lane's own: an instance a feature launches, or the template of the instances it provisions.
			const declared = configsUnder(directory, fs).filter((file) => !listed.includes(file));
			// A feature also launches an instance whose config the group's directory declares besides the group's own, whose ports follow from
			// the group's, so it counts as an instance the lane starts without adding a port of its own.
			const beside = configsBeside(directory, listed, fs);
			// A template isn't run itself, so its port is the instance's, which the feature derives; only a config a run starts states one.
			const ports = await Promise.all(
				[
					...listed.map((file) => ({ file, launched: false })),
					...declared.filter((file) => STARTED_CONFIG_FILE.test(path.basename(file))).map((file) => ({ file, launched: true })),
				].map(async ({ file, launched }) => {
					const { steppers, moduleOptions } = reader.ofBases([file]);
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
				const stated = reader.ofBases([file]).writes;
				return stated === undefined ? [] : reader.locate(stated, directory).map((written) => path.resolve(directory, written));
			});
			// The configs of the lane itself run in the order the suite lists them, so only a config of another directory gives the lane its place.
			const files = listed.map((file) => path.resolve(file));
			const informedBy = listed
				.flatMap((file) => reader.ofBases([file]).informedBy?.map((informant) => path.resolve(directory, informant)) ?? [])
				.filter((file) => !files.includes(file));
			return { configs: laneConfigs, files, informedBy, ports: ports.flat(), writes, instances: laneConfigs.length + declared.length + beside.length };
		}),
	);
}

/** The directories a search for configs doesn't enter: installed packages, builds and captures. */
const NOT_CONFIGS = new Set(["node_modules", "build", "capture"]);
/** A config a run starts itself: a group's own config and the instance configs its features launch. */
const STARTED_CONFIG_FILE = /^config.*\.json$/;
/** A config's file, by its name: one a run starts, beside `*.base.json`, the template of the instances a group's features provision. */
const CONFIG_FILE = /^(?:config|.*\.base)\.json$/;
/** The configs of instances a feature launches from the group's own directory: each config file it holds besides the lane's own, and besides
 *  the bases its own configs extend. */
const configsBeside = (directory: string, listed: readonly string[], fs: TConfigFiles): string[] => {
	const own = new Set(listed.map((file) => path.resolve(file)));
	const held = fs
		.readdirSync(directory)
		.filter((name) => STARTED_CONFIG_FILE.test(String(name)))
		.map((name) => path.resolve(directory, String(name)));
	// A base a package names isn't a file of this directory, so only a base named by its path excludes one.
	const extended = new Set(
		held.flatMap((file) => {
			const { extends: base } = new ConfigReader(fs).stated(file);
			return base === undefined || namesPackage(base) ? [] : [path.resolve(path.dirname(file), base)];
		}),
	);
	return held.filter((file) => !own.has(file) && !extended.has(file));
};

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
		for (const later of lane.configs.slice(at + 1)) console.error(`\n${suite}: ${sharesFilesRefusal(later, config)}`);
		return { config, code };
	}
	return undefined;
}

/** Runs each config of the suite `suite` names as `haibun-cli config` with the other words and options of `args`, from `cwd`, the
 *  starting directory of the command, each through `run`. The suite's lanes run at once, as many as the host's processors hold, where their ports differ
 *  by more than the derived span and neither reads what the other leaves (`informedBy`), and each lane runs its configs in the order the suite lists them. A lane waits while the instances of the
 *  lanes running hold more of the host's processors than it leaves, so a config that launches several instances at once never shares the host
 *  with every other config's instances, and the lane that declares most instances starts first. After a config fails, the other lanes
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
	const stay = env[STAY_ENV];
	if (!rehearsal && stay) {
		console.error(`\n${SYMBOLS.failed.glyph} ${suiteStaysRefusal(suite, stay)}`);
		return 1;
	}
	const ordered = lanesInOrder(rehearsal ? rehearsalLanes(configs) : await lanesOf(configs, env, ports));
	for (const { placed, waitsFor } of ordered) if (waitsFor.length > 0) console.info(`${suite}: ${placed.path} runs ${placedSaid(placed)}`);
	const waiting = ordered.map(({ lane }) => lane);
	const waitsFor = new Map(ordered.map((one) => [one.lane, one.waitsFor]));
	/** The lanes that ended with each config passed. */
	const passed = new Set<TLane>();
	/** Holds the config that failed, by each lane that waits for what it leaves. */
	const readers = new HeldReaders<TLane, string>((writer, reader) => waitsFor.get(reader)?.includes(writer) === true);
	const concurrency = rehearsal ? ports.suite.rehearsalConcurrency : ports.suite.concurrency;
	const capacity = ports.suite.instanceCapacity;
	const running = new Map<TLane, Promise<void>>();
	const failed: { config: string; code: number }[] = [];
	/** The processors the instances of the lanes running hold: a lane takes processors for its instances when it starts, and gives them
	 *  back when its last config ends, which is where its instances stop. */
	let held = 0;
	while (running.size > 0 || waiting.length > 0) {
		for (const lane of [...waiting]) {
			const failing = readers.heldBy(lane);
			if (failing === undefined) continue;
			waiting.splice(waiting.indexOf(lane), 1);
			for (const config of lane.configs) console.error(`\n${suite}: ${sharesFilesRefusal(config, failing)}`);
		}
		const ready = waiting.filter((lane) => waitsFor.get(lane)?.every((other) => passed.has(other)));
		for (const lane of startOrder(ready, held, capacity)) {
			if (running.size >= concurrency || [...running.keys()].some((other) => lanesCollide(lane, other))) continue;
			waiting.splice(waiting.indexOf(lane), 1);
			const holding = laneStartCost(lane);
			held += holding;
			running.set(
				lane,
				runLane(suite, lane, rest, cwd, run).then((ended) => {
					held -= holding;
					if (ended === undefined) passed.add(lane);
					else {
						failed.push(ended);
						readers.failed(lane, ended.config);
					}
					running.delete(lane);
				}),
			);
		}
		if (running.size > 0) await Promise.race(running.values());
	}
	for (const { config, code } of failed) console.error(`\n${suite}: ${configEndedRefusal(config, code)}`);
	const [first] = failed;
	if (first !== undefined) return first.code;
	console.info(`\n${suite}: each of ${configs.length} configs passed.`);
	return 0;
}

/** Returns the config file of each config the suite `file` lists, by its path from the working directory, as a run reads it. Throws
 *  where `file` isn't a suite. */
export function suiteConfigFiles(file: string, fs: TConfigFiles): string[] {
	const suite = suiteOf(file, fs);
	if (suite === undefined) throw new Error(notASuite(file));
	const reader = new ConfigReader(fs);
	return suite.configs.map((config) => reader.fileFrom([config]));
}
