/**
 * The configuration a run reads: the config file its bases name, with the configuration it extends, read through the file
 * system it is given.
 */
import path from "node:path";
import { namesPackage, SpeclSchema, type TSpecl, type TStepperEntry } from "@haibun/core/lib/actuality.js";
import { CONFIG_JSON } from "../domains/config-file.js";
import type { TConfigFiles } from "../ports.js";
import type { TBase } from "@haibun/core/lib/world.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";

/** Returns whether a run reads the .env file of its starting directory: where its configuration states `dotenv`. A configuration
 *  that doesn't state it runs the same with or without the file. */
export const readsDotenv = (specl: TSpecl): boolean => specl.dotenv === true;

const sameEntry = (a: TStepperEntry, b: TStepperEntry): boolean => JSON.stringify(a) === JSON.stringify(b);
const withoutExtends = (specl: TSpecl): TSpecl => Object.fromEntries(Object.entries(specl).filter(([key]) => key !== "extends")) as TSpecl;

/** The message for a config that lists steppers its base already lists, which it removes. */
export const repeatedStepperRefusal = (ownFile: string, repeated: readonly TStepperEntry[], baseFile: string): string =>
	`the configuration ${ownFile} lists ${repeated.map((s) => JSON.stringify(s)).join(", ")}, which its base ${baseFile} already lists. Remove them from ${ownFile}.`;
/** The message for a chain of extends that returns to a config already in it, with the files of the chain in order. */
export const extendsItselfRefusal = (file: string, chain: readonly string[]): string =>
	`the configuration ${file} extends itself through ${chain.join(" -> ")}. Remove one extends from the chain.`;

/** Returns the configuration `own` states with the configuration `base` that it extends. The base's steppers come first, then the
 *  config's own. The other keys the config states replace the base's, apart from the options, module options, parameters and process
 *  environment, which add to the base's, and the `dependsOn` paths, which join the base's. A base's `dependsOn` path is read from the
 *  config that extends it, and a dependency named by its package stays as it is named. Throws where the config lists a stepper that
 *  its base lists. */
function extendedSpecl(base: TSpecl, own: TSpecl, ownFile: string, baseFile: string): TSpecl {
	const repeated = own.steppers.filter((added) => base.steppers.some((held) => sameEntry(held, added)));
	if (repeated.length > 0) throw new Error(repeatedStepperRefusal(ownFile, repeated, baseFile));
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

/** Returns the bases a config states, each read from the config's directory, or that directory alone where it states none. */
export const statedBases = ({ bases }: Pick<TSpecl, "bases">): readonly string[] => (bases === undefined ? ["."] : bases);

/** Reads configs through one file system: the config a word or the bases name, with the config it extends, and the bases by their paths. */
export class ConfigReader {
	constructor(private readonly fs: TConfigFiles) {}

	/** Returns the config file a word names: a JSON file that exists, or the config.json of a directory. Returns undefined where the
	 *  word names a different path. */
	named(word: string): string | undefined {
		return word.endsWith("json") && this.fs.existsSync(word) ? word : this.fs.existsSync(`${word}/${CONFIG_JSON}`) ? `${word}/${CONFIG_JSON}` : undefined;
	}

	/** Returns the configuration file a run reads. The first base that names a config gives that file. The working directory's
	 *  config.json is the fallback. */
	fileFrom(bases: TBase): string {
		const found = bases.map((base) => this.named(base)).find((config) => config !== undefined);
		return found === undefined ? `./${CONFIG_JSON}` : found;
	}

	/** Returns the configuration `file` states itself, without the one it extends. Throws where it doesn't read or parse. */
	stated(file: string): TSpecl {
		try {
			const { $schema: _schema, ...stated } = SpeclSchema.parse(JSON.parse(this.fs.readFileSync(file, "utf-8")));
			return stated;
		} catch (e: unknown) {
			throw new Error(`the configuration ${file} couldn't be read or parsed: ${errorDetail(e)}`);
		}
	}

	/** Returns the configuration a file states, with the configuration it extends: a config named by its path from the file, or by a
	 *  package's export, such as `@haibun/cli/config.base.json`, which is found from the file's directory as Node finds a package. Throws
	 *  where a configuration doesn't read or parse, or where the extends chain returns to a file already in the chain. */
	private extended(file: string, passed: readonly string[]): TSpecl {
		const at = path.resolve(file);
		if (passed.includes(at)) throw new Error(extendsItselfRefusal(file, [...passed, at]));
		const own = this.stated(file);
		if (own.extends === undefined) return own;
		const baseFile = namesPackage(own.extends) ? this.fs.packageLocation(own.extends, path.dirname(file)) : path.resolve(path.dirname(file), own.extends);
		return extendedSpecl(this.extended(baseFile, [...passed, at]), own, file, baseFile);
	}

	/** Returns the configuration the bases name: a JSON config file, or the config.json of a directory. Throws where the bases
	 *  name more than one configuration, or where the configuration doesn't read or parse. */
	ofBases(bases: TBase): TSpecl {
		const found = bases.filter((base) => this.named(base) !== undefined);
		if (found.length > 1) throw new Error(`the bases contain several configurations: ${found.join(", ")}. Choose one of them with --config.`);
		return this.extended(this.fileFrom(bases), []);
	}

	/** Returns each base by its path, with a base a package's export names found from `from` as Node finds a package. */
	locate(bases: readonly string[], from: string): TBase {
		return bases.map((base) => (namesPackage(base) ? this.fs.packageLocation(base, from) : base));
	}
}
