/**
 * The configuration a run reads: the config file its bases name, with the configuration it extends, read through the file
 * system it is given.
 */
import path from "node:path";
import { parseEnv } from "node:util";
import { namesPackage, SpeclSchema, type TSpecl, type TStepperEntry } from "@haibun/core/lib/actuality.js";
import type { TConfigFiles } from "../ports.js";
import type { TBase } from "@haibun/core/lib/world.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import type { TFileSystem } from "@haibun/core/lib/adapters/workspace-lib.js";

/** The file of a run's starting directory that holds the values of the external services its features use. */
export const DOTENV = ".env";

/** Returns whether a run reads the .env file of its starting directory: where its configuration states `dotenv`. A configuration
 *  that doesn't state it runs the same with or without the file. */
export const readsDotenv = (specl: TSpecl): boolean => specl.dotenv === true;

/** Returns the values of a run's `.env` files: the one in its starting directory `runDir`, and the one beside the config file
 *  `configFile`, where a group of features keeps the addresses, accounts and secrets of the services its features use. A value beside the
 *  config is that group's own and takes precedence over the starting directory's. Reads neither where `specl` doesn't state `dotenv`, and
 *  none of a file that isn't there. */
export function dotenvOf(specl: TSpecl, runDir: string, configFile: string, fs: TFileSystem): Record<string, string> {
	if (!readsDotenv(specl)) return {};
	const inDir = (dir: string): Record<string, string> => {
		const file = path.join(dir, DOTENV);
		if (!fs.existsSync(file)) return {};
		const stated = parseEnv(String(fs.readFileSync(file, "utf-8")));
		return Object.fromEntries(Object.entries(stated).filter((entry): entry is [string, string] => entry[1] !== undefined));
	};
	const started = inDir(runDir);
	const own = path.resolve(path.dirname(configFile));
	return path.resolve(runDir) === own ? started : { ...started, ...inDir(own) };
}

/** Returns the config file a word names: a JSON file that exists, or the config.json of a directory. Returns undefined where the
 *  word names a different path. */
export const namedConfig = (word: string, fs: TFileSystem): string | undefined =>
	word.endsWith("json") && fs.existsSync(word) ? word : fs.existsSync(`${word}/config.json`) ? `${word}/config.json` : undefined;

/** Returns the configuration file a run reads. The first base that names a config gives that file. The working directory's
 *  config.json is the fallback. */
export function configFileFrom(bases: TBase, fs: TFileSystem): string {
	const found = bases?.map((base) => namedConfig(base, fs)).find((config) => config !== undefined);
	return found === undefined ? "./config.json" : found;
}

const sameEntry = (a: TStepperEntry, b: TStepperEntry): boolean => JSON.stringify(a) === JSON.stringify(b);
const withoutExtends = (specl: TSpecl): TSpecl => Object.fromEntries(Object.entries(specl).filter(([key]) => key !== "extends")) as TSpecl;

/** Returns the configuration `own` states with the configuration `base` that it extends. The base's steppers come first, then the
 *  config's own. The other keys the config states replace the base's, apart from the options, module options, parameters and process
 *  environment, which add to the base's, and the `dependsOn` paths, which join the base's. A base's `dependsOn` path is read from the
 *  config that extends it, and a dependency named by its package stays as it is named. Throws where the config lists a stepper that
 *  its base lists. */
function extendedSpecl(base: TSpecl, own: TSpecl, ownFile: string, baseFile: string): TSpecl {
	const repeated = own.steppers.filter((added) => base.steppers.some((held) => sameEntry(held, added)));
	if (repeated.length > 0)
		throw new Error(`the configuration ${ownFile} lists ${repeated.map((s) => JSON.stringify(s)).join(", ")}, which its base ${baseFile} lists. Remove them from ${ownFile}.`);
	const fromHere = (dep: string): string => (namesPackage(dep) ? dep : path.relative(path.dirname(ownFile), path.resolve(path.dirname(baseFile), dep)));
	const joined = <T>(held: T[] | undefined, added: T[] | undefined): T[] | undefined =>
		held === undefined ? added : added === undefined ? held : [...new Set([...held, ...added])];
	const merged = {
		...withoutExtends(base),
		...withoutExtends(own),
		steppers: [...base.steppers, ...own.steppers],
		dependsOn: joined(base.dependsOn?.map(fromHere), own.dependsOn),
	};
	for (const key of ["options", "moduleOptions", "appParameters", "env"] as const)
		if (base[key] !== undefined || own[key] !== undefined) Object.assign(merged, { [key]: { ...base[key], ...own[key] } });
	return merged;
}

/** Returns the configuration a file states, with the configuration it extends: a config named by its path from the file, or by a
 *  package's export, such as `@haibun/cli/config.base.json`, which is found from the file's directory as Node finds a package. Throws
 *  where a configuration doesn't read or parse, or where the extends chain returns to a file already in the chain. */
function readSpecl(file: string, fs: TConfigFiles, passed: readonly string[]): TSpecl {
	const at = path.resolve(file);
	if (passed.includes(at)) throw new Error(`the configuration ${file} extends itself through ${[...passed, at].join(" -> ")}. Remove one extends from the chain.`);
	let own: TSpecl;
	try {
		const { $schema: _schema, ...rest } = SpeclSchema.parse(JSON.parse(fs.readFileSync(file, "utf-8")));
		own = rest;
	} catch (e: unknown) {
		throw new Error(`the configuration ${file} doesn't read or parse: ${errorDetail(e)}`);
	}
	if (own.extends === undefined) return own;
	const baseFile = namesPackage(own.extends) ? fs.packageLocation(own.extends, path.dirname(file)) : path.resolve(path.dirname(file), own.extends);
	return extendedSpecl(readSpecl(baseFile, fs, [...passed, at]), own, file, baseFile);
}

/** Returns the configuration the bases name: a JSON config file, or the config.json of a directory. Throws where the bases
 *  name more than one configuration, or where the configuration doesn't read or parse. */
export function getConfigFromBase(bases: TBase, fs: TConfigFiles): TSpecl {
	const found = bases?.filter((base) => namedConfig(base, fs) !== undefined);
	if (found?.length > 1) throw new Error(`the bases name several configurations: ${found.join(", ")}. Name one of them with --config.`);
	const f = configFileFrom(bases, fs);
	return readSpecl(f, fs, []);
}

/** Returns each base by its path, with a base a package's export names found from `from` as Node finds a package. */
export const locatedBases = (bases: readonly string[], fs: TConfigFiles, from: string): TBase => bases.map((base) => (namesPackage(base) ? fs.packageLocation(base, from) : base));
