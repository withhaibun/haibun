/**
 * Computes the dependencies of a group of features and the digest of the present content of each. The digests are the state.
 *
 * A group's dependencies are derived from its configuration and aren't declared a second time. The steppers a
 * configuration lists name the modules a run exercises. Each stepper resolves to a file. The file resolves to the module
 * that contains it. A module resolves to the source directory its tsconfig.json declares. A module also resolves to each
 * linked package in the `dependencies` of its package.json, a workspace or a `file:` dependency. An application's configuration lists framework modules
 * and its own modules, so its dependencies include both without a separate declaration. A group adds its own paths
 * through `dependsOn`, and states through `dotenv` whether a run reads its .env file, which the conditions of its
 * actuality hold as part of its configuration.
 *
 * The state is the digest of each of those paths, over the content of every file under it that its repository tracks or would
 * track. It excludes ignored files. An ignored file is derived output. The state is read from the working tree, so it
 * includes changes that aren't committed.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import nodeFS from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import * as z from "zod";
import { CAPTURE } from "../domains/protocol.js";
import { BACKGROUNDS_DIR, FEATURES_DIR, namesPackage, type TSpecl } from "../actuality/domains/actuality.js";
import { checkoutOf, gitEnv, gitIsInstalled } from "./listed-files.js";
import { createSteppers, errorDetail } from "../domains/util.js";
import { constructorName } from "../domains/constructor-name.js";
import { StepperKinds } from "../steps/domains/stepper.js";
import { getModuleLocation, getSteppers, isUnresolvedPackage, packageLocation } from "./workspace-lib.js";
import { itemAt } from "../domains/item-at.js";
import { bundleOutputKey, featureImportsKey, sha256, type TDigest } from "../domains/digest.js";

const PackageDependenciesSchema = z.object({ dependencies: z.record(z.string(), z.string()).optional() });
const TsConfigSchema = z.object({ compilerOptions: z.object({ rootDir: z.string().optional(), outDir: z.string().optional() }).optional() });
const GitStderrSchema = z.object({ stderr: z.string().optional() });

/** The name of the file that records a group's actualities: the state each read, and the outcome and duration of each of its
 *  levels. The file is written beside the group's configuration. The state excludes every file with this name, because an
 *  actuality's record of itself isn't part of the state it read. */
export const ACTUALITIES_FILE = "actualities.json";
/** The git merge driver that combines two branches' actualities files entry by entry, which a repository's `.gitattributes` names
 *  for the file and `haibun-install-hooks` registers with each checkout. */
export const ACTUALITIES_MERGE_DRIVER = "haibun-actualities";
/** The directory that holds a package npm installs, rather than links. */
const NODE_MODULES = "node_modules";
const PACKAGE_JSON = "package.json";
const UTF8 = "utf-8";

/** The refusal of a module that depends on a package no directory at or above the module installs. */
export const missingDependencyRefusal = (moduleDir: string, name: string): string => `${moduleDir} depends on ${name}, which isn't installed at or above it. Run npm install.`;

/** The lead of the refusal of a tsconfig file that isn't JSON, which names the file. */
export const tsconfigUnreadableLead = (tsconfig: string): string => `${tsconfig} could not be read as JSON`;

/** The refusal of a dependsOn path that doesn't exist, which names the entry and the path it resolves to. */
export const dependsOnMissingRefusal = (dep: string, at: string): string => `dependsOn lists ${dep}, but ${at} doesn't exist. Create the path or remove the entry from dependsOn.`;

/** The lead of the refusal of a directory where git can't report its top level, which precedes git's reason. */
export const gitRevParseFailedSaid = (dir: string): string => `git rev-parse --show-toplevel failed in ${dir}`;

/** The refusal of two sources whose digests share a key, since one digest would overwrite the other. */
export const sameSourceKeyRefusal = (key: string): string =>
	`two sources have the same key ${key}, so one's digest would overwrite the other's. Move one root, or rename one stepper.`;

/** The refusal of two bases that hold a feature at one path, since one digest would replace the other. */
export const sameFeaturePathRefusal = (at: string): string => `two bases contain the feature ${at}, so one's digest would overwrite the other's. Move one feature.`;

/** The module directory each directory resolves to, read once per process, since a module's place doesn't move while a process reads its state. */
const moduleRoots = new Map<string, string | undefined>();

/** Returns the directory of the module that contains a path. That directory is the nearest directory at or above the
 *  path that contains a package.json. Returns undefined for a path that isn't inside a module. */
export function moduleRootOf(location: string): string | undefined {
	let dir = nodeFS.existsSync(location) && nodeFS.statSync(location).isDirectory() ? location : path.dirname(location);
	const walked: string[] = [];
	let root: string | undefined;
	for (;;) {
		const known = moduleRoots.get(dir);
		if (known !== undefined || moduleRoots.has(dir)) {
			root = known;
			break;
		}
		walked.push(dir);
		if (nodeFS.existsSync(path.join(dir, PACKAGE_JSON))) {
			root = dir;
			break;
		}
		const up = path.dirname(dir);
		if (up === dir) break;
		dir = up;
	}
	for (const visited of walked) moduleRoots.set(visited, root);
	return root;
}

/** Returns the real path of a location. Where the location doesn't exist, returns the real path of its nearest existing
 *  ancestor. A stepper resolves to a file named without its extension, so the file can be absent while its directory
 *  exists. A module linked into node_modules resolves to its directory in the repository that contains its sources. */
function whereItIs(location: string): string {
	let at = location;
	while (!nodeFS.existsSync(at)) {
		const up = path.dirname(at);
		if (up === at) return at;
		at = up;
	}
	return nodeFS.realpathSync(at);
}

/** Returns the real path of each of `bases` from `cwd` that this checkout holds. A run recorded in another checkout may name a base that isn't
 *  here, such as a library linked under a group's directory, and it holds no source: its nearest existing ancestor is another directory. */
const heldBases = (bases: readonly string[], cwd: string): string[] =>
	bases
		.map((base) => path.resolve(cwd, base))
		.filter((base) => nodeFS.existsSync(base))
		.map((base) => nodeFS.realpathSync(base));

/** Returns the real path of a location whose last segments may be absent: the real path of its nearest existing ancestor, with the
 *  absent segments after it. A stepper named through a linked package resolves under node_modules, and its source is found from its
 *  module's real directory. */
function realLocation(location: string): string {
	const held = whereItIs(location);
	let existing = location;
	while (!nodeFS.existsSync(existing) && path.dirname(existing) !== existing) existing = path.dirname(existing);
	return path.join(held, path.relative(existing, location));
}

/** Returns the real directory of each package in the `dependencies` of a module's package.json that is linked rather than installed: a
 *  workspace or a `file:` dependency, whose real directory is outside every node_modules. A change in one of those directories changes
 *  what the module runs, and an installed package's content isn't part of a repository's state. Node's own lookup paths from the module
 *  find each package. Throws where a dependency isn't installed at or above the module. */
function dependedModules(moduleDir: string): string[] {
	const pkgJson = path.join(moduleDir, PACKAGE_JSON);
	if (!nodeFS.existsSync(pkgJson)) return [];
	const pkg = PackageDependenciesSchema.parse(JSON.parse(nodeFS.readFileSync(pkgJson, UTF8)));
	const lookup = createRequire(pkgJson).resolve.paths;
	return (pkg.dependencies === undefined ? [] : Object.keys(pkg.dependencies)).flatMap((name) => {
		const found = lookup(name)
			?.map((dir) => path.join(dir, name))
			.find((candidate) => nodeFS.existsSync(candidate));
		if (found === undefined) throw new Error(missingDependencyRefusal(moduleDir, name));
		const real = nodeFS.realpathSync(found);
		return real.split(path.sep).includes(NODE_MODULES) ? [] : [real];
	});
}

/** The files that state a module's source and output directories, in the order read: its tsconfig.json, and the build's own where
 *  tsconfig.json holds only the options every build of the module shares. */
const MODULE_TSCONFIGS = ["tsconfig.json", "tsconfig.build.json"] as const;

/** Returns the compiler options a tsconfig file of a module states, where it states them. Throws where the file isn't JSON. */
function compilerOptionsOf(tsconfig: string, moduleDir: string): z.output<typeof TsConfigSchema>["compilerOptions"] {
	try {
		return TsConfigSchema.parse(JSON.parse(nodeFS.readFileSync(tsconfig, UTF8))).compilerOptions;
	} catch (err: unknown) {
		throw new Error(`${tsconfigUnreadableLead(tsconfig)}, so the source directory of ${moduleDir} can't be determined. Correct the file: ${errorDetail(err)}`);
	}
}

type TModuleDirs = { rootDir: string; outDir?: string };
/** The directories each module declares, read once per process, as a module's tsconfig files don't change while a process reads its state. */
const moduleDirs = new Map<string, TModuleDirs>();

/** Returns the real path of the `compilerOptions.rootDir` and optional `outDir` that a module declares, in the first of
 *  `MODULE_TSCONFIGS` that states either, and the module's own directory where each file leaves both unstated. */
export function moduleDirsOf(moduleDir: string): TModuleDirs {
	const known = moduleDirs.get(moduleDir);
	if (known !== undefined) return known;
	const read = readModuleDirs(moduleDir);
	moduleDirs.set(moduleDir, read);
	return read;
}

/** Returns the built file of the TypeScript source `source`, in the outDir its module's tsconfig states. */
export function builtFileOf(source: string): string {
	const root = moduleRootOf(source);
	const { rootDir, outDir } = root === undefined ? {} : moduleDirsOf(root);
	if (rootDir === undefined || outDir === undefined) throw new Error(`${source} isn't in a module whose tsconfig states a rootDir and an outDir, so it has no built file.`);
	return path.join(outDir, path.relative(rootDir, source)).replace(/\.ts$/, ".js");
}

function readModuleDirs(moduleDir: string): TModuleDirs {
	const stated = MODULE_TSCONFIGS.map((name) => path.join(moduleDir, name))
		.filter((file) => nodeFS.existsSync(file))
		.map((file) => ({ tsconfig: file, options: compilerOptionsOf(file, moduleDir) }))
		.find(({ options }) => options?.rootDir !== undefined || options?.outDir !== undefined);
	if (stated?.options === undefined) return { rootDir: moduleDir };
	const { tsconfig, options } = stated;
	const { rootDir, outDir } = options;
	let resolvedRoot = moduleDir;
	if (rootDir) {
		const sources = path.resolve(moduleDir, rootDir);
		if (!nodeFS.existsSync(sources)) throw new Error(`${tsconfig} declares rootDir ${rootDir}, and ${sources} doesn't exist. Create the directory or correct rootDir.`);
		resolvedRoot = nodeFS.realpathSync(sources);
	}
	const resolvedOut = outDir && nodeFS.existsSync(path.resolve(moduleDir, outDir)) ? nodeFS.realpathSync(path.resolve(moduleDir, outDir)) : undefined;
	return resolvedOut === undefined ? { rootDir: resolvedRoot } : { rootDir: resolvedRoot, outDir: resolvedOut };
}

/** Returns the real path of the `compilerOptions.rootDir` that a module's tsconfig.json declares. */
function sourcesOf(moduleDir: string): string {
	return moduleDirsOf(moduleDir).rootDir;
}

const TS_EXTENSIONS = [".ts", ".tsx", ".mts"] as const;
/** The script, from a module's directory, that builds the bundles a browser loads. */
const BUNDLE_SCRIPT = path.join("scripts", "bundles.ts");
/** Where a module's bundle builds write their metafiles, each naming the inputs of its bundle, as `@haibun/tooling/bundles.js` writes them. */
const BUNDLE_METAFILES = path.join("build", "metafiles");
const METAFILE_SUFFIX = ".meta.json";
const MetafileSchema = z.object({ outputs: z.record(z.string(), z.object({ inputs: z.record(z.string(), z.unknown()) })) });
/** The source map a build writes beside an output, which a page loads for a reader of its code and doesn't run. */
const SOURCE_MAP_SUFFIX = ".map";
/** Whether a file is a source an import reaches. Any other file under a root, such as a rule file a module reads as it runs, is part
 *  of the root's state whether or not a source names it. */
const isSource = (file: string): boolean => TS_EXTENSIONS.some((ext) => file.endsWith(ext));
const JS_EXTENSION = /\.(?:m|c)?js$/;
const STATIC_IMPORT_SPECIFIER = /(?:from\s+|^\s*import\s+)["']([^"']+)["']/gm;
const DYNAMIC_IMPORT_SPECIFIER = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
/** A module a source starts as a worker or a child, which it names by its URL from the source's own. */
const MODULE_URL_SPECIFIER = /\bnew\s+URL\s*\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url\s*\)/g;

/** Resolves a candidate file path (with or without extension, or `.js` mapped to `.ts`) to an existing real path. */
function existingSourceFile(candidate: string): string | undefined {
	const stem = candidate.replace(JS_EXTENSION, "");
	const tries = [candidate, ...TS_EXTENSIONS.map((ext) => `${stem}${ext}`), ...TS_EXTENSIONS.map((ext) => path.join(stem, `index${ext}`))];
	for (const entry of tries) {
		if (nodeFS.existsSync(entry) && nodeFS.statSync(entry).isFile()) return nodeFS.realpathSync(entry);
	}
	return undefined;
}

/** Maps a compiled or source file path inside `moduleDir` to its `.ts` source file under `rootDir`, where one exists. */
function toSourceFile(location: string, moduleDir: string): string | undefined {
	const filePath = realLocation(location);
	const direct = existingSourceFile(filePath);
	if (direct !== undefined && isSource(direct)) return direct;
	const { rootDir, outDir } = moduleDirsOf(moduleDir);
	const base = outDir !== undefined && (filePath === outDir || filePath.startsWith(`${outDir}${path.sep}`)) ? outDir : moduleDir;
	const rel = path.relative(base, filePath);
	if (rel.startsWith("..")) return undefined;
	return existingSourceFile(path.join(rootDir, rel));
}

/** Extracts the static ES import and export, the string-literal `import()` and the module URL specifiers from TypeScript source text. */
const importSpecifiersOf = (text: string): string[] =>
	[STATIC_IMPORT_SPECIFIER, DYNAMIC_IMPORT_SPECIFIER, MODULE_URL_SPECIFIER].flatMap((pattern) =>
		[...text.matchAll(pattern)].flatMap((match) => (match[1] === undefined ? [] : [match[1]])),
	);

/** Collects TypeScript files under a directory or single file path, skipping `node_modules`, hidden directories, the `capture` directories
 *  a run writes, and the output directory of the module that holds the path. Those are derived output, which the state excludes. */
function tsFilesUnder(at: string): string[] {
	if (!nodeFS.existsSync(at)) return [];
	const stat = nodeFS.statSync(at);
	if (stat.isFile()) return TS_EXTENSIONS.some((ext) => at.endsWith(ext)) ? [nodeFS.realpathSync(at)] : [];
	const holder = moduleRootOf(at);
	const derived = holder === undefined ? undefined : moduleDirsOf(holder).outDir;
	const found: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of nodeFS.readdirSync(dir, { withFileTypes: true })) {
			if (entry.name === NODE_MODULES || entry.name === CAPTURE || entry.name.startsWith(".")) continue;
			const child = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (child !== derived) walk(child);
			} else if (entry.isFile() && TS_EXTENSIONS.some((ext) => entry.name.endsWith(ext))) found.push(nodeFS.realpathSync(child));
		}
	};
	walk(at);
	return found;
}

/** The files a source names by its imports, each resolved to a source file of a linked module, where `resolved` holds each specifier
 *  resolved from a directory in the walk so far. An installed package is outside the state. */
function importedFiles(file: string, resolved: Map<string, string[]>): string[] {
	const fromDir = path.dirname(file);
	const resolve = (specifier: string): string[] => {
		if (specifier.startsWith(".")) return [existingSourceFile(path.resolve(fromDir, specifier))].filter((at) => at !== undefined);
		if (!namesPackage(specifier)) return [];
		try {
			const loc = packageLocation(specifier, fromDir, nodeFS);
			const mod = moduleRootOf(whereItIs(loc));
			return mod === undefined || mod.split(path.sep).includes(NODE_MODULES) ? [] : [toSourceFile(loc, mod)].filter((at) => at !== undefined);
		} catch (err) {
			// A package that isn't installed, or doesn't export the subpath, is outside the state, as an installed package is.
			if (isUnresolvedPackage(err)) return [];
			throw err;
		}
	};
	return importSpecifiersOf(nodeFS.readFileSync(file, UTF8)).flatMap((specifier) => {
		const key = `${fromDir}\0${specifier}`;
		const known = resolved.get(key) ?? resolve(specifier);
		resolved.set(key, known);
		return known;
	});
}

/** A stepper a config lists, as a feature's reads of the sources name it: the key the digests state it by, the entry the config names it
 *  by, and whether it loads pages, so a feature that runs its steps reads the browser bundles too. */
export type TStepperSource = { key: string; entry: string; pages: boolean };

/** What a config's features can read of its sources: the files each listed stepper's imports reach, by its key, with the inputs of the
 *  browser bundles where it loads pages; the files the sources of each base outside its features and backgrounds directories import, which
 *  every feature reads; the files each source in a base's features directory imports, by the path a feature's result states, which that
 *  feature reads; the sources in each base's backgrounds directory with the files they import, which every feature reads through the
 *  lines the backgrounds expand to; and, where a listed stepper loads pages, the sources of each output of each browser bundle a reached
 *  module builds, by `bundleOutputKey`, with the keys of the outputs each output file name names, which a feature reads where a page of
 *  its own loaded a file of that name. */
export type TSourceReach = {
	steppers: ReadonlyMap<string, ReadonlySet<string>>;
	bases: ReadonlySet<string>;
	features: ReadonlyMap<string, ReadonlySet<string>>;
	backgrounds: ReadonlySet<string>;
	bundles: ReadonlyMap<string, ReadonlySet<string>>;
	served: ReadonlyMap<string, readonly string[]>;
};

/** An output of a browser bundle's build: the key of its sources' digest, its file's name, and its sources. */
type TBundleOutput = { key: string; name: string; files: string[] };

/** Returns the path a feature's result states of the file `file` in the features directory `dir` of its base, such as `/features/login.feature.ts`. */
const featurePathOf = (dir: string, file: string): string => `/${path.relative(path.dirname(dir), file)}`;

/** Returns each stepper of `specl` that runs in this process as a feature's reads name it: by its name, with whether it loads pages. A remote
 *  stepper runs in another instance, which verifies its own dependencies. A stepper named by a relative path resolves against `cwd`. */
export async function stepperSources(specl: Pick<TSpecl, "steppers">, cwd: string): Promise<TStepperSource[]> {
	const entries = specl.steppers.filter((entry) => typeof entry === "string");
	return await Promise.all(
		entries.map(async (entry) => {
			const [stepper] = createSteppers(await getSteppers([entry.startsWith(".") ? path.resolve(cwd, entry) : entry]));
			if (stepper === undefined) throw new Error(`the stepper ${entry} didn't load, so the sources its features read can't be determined. Correct the config's steppers.`);
			return { key: constructorName(stepper), entry, pages: stepper.kind === StepperKinds.BROWSER };
		}),
	);
}

/** Returns each output of each browser bundle the module at `moduleDir` builds that holds a source, from the metafiles its build writes,
 *  keyed by paths from `cwd`, or undefined where it hasn't built them. An installed package's input is outside the state, and so is an
 *  output that holds no other input. A metafile is in the folder of its build's output directory below `BUNDLE_METAFILES`. */
function bundleOutputs(moduleDir: string, cwd: string): TBundleOutput[] | undefined {
	const metafiles = path.join(moduleDir, BUNDLE_METAFILES);
	if (!nodeFS.existsSync(metafiles)) return undefined;
	const files = nodeFS.readdirSync(metafiles, { recursive: true, encoding: UTF8 }).filter((file) => file.endsWith(METAFILE_SUFFIX));
	return files.flatMap((file) => {
		const outdir = path.relative(cwd, path.join(moduleDir, path.dirname(file)));
		const { outputs } = MetafileSchema.parse(JSON.parse(nodeFS.readFileSync(path.join(metafiles, file), UTF8)));
		return Object.entries(outputs).flatMap(([output, { inputs }]) => {
			if (output.endsWith(SOURCE_MAP_SUFFIX)) return [];
			const held = Object.keys(inputs)
				.filter((input) => !input.split("/").includes(NODE_MODULES))
				.map((input) => path.resolve(moduleDir, input))
				.filter((at) => nodeFS.existsSync(at))
				.map((at) => nodeFS.realpathSync(at))
				.sort();
			const [first] = held;
			return first === undefined ? [] : [{ key: bundleOutputKey(outdir, path.relative(cwd, first)), name: path.basename(output), files: held }];
		});
	});
}

/**
 * Walks the imports of each stepper in `steppers` and of each TypeScript file under `bases`, returning the real path of each source each
 * reaches. A stepper whose entry doesn't map to a TypeScript source reaches its module's whole source directory. Where a stepper loads pages,
 * the reach holds the sources of each output of the browser bundles of each module the walks reach that builds them (`BUNDLE_SCRIPT`), since
 * a page reads its sources through a bundle, which an import from a stepper doesn't name; a stepper that loads pages reaches the whole
 * source directory of such a module that hasn't built its bundles. A source in a base's features directory is walked apart from the
 * base's other sources, so a source one feature alone imports is that feature's and not every feature's. A source in a base's backgrounds
 * directory is walked apart too, since a feature reads the lines the backgrounds expand to and not their sources. Throws where two bases
 * hold a feature source at one path.
 */
export function sourceReach(steppers: readonly TStepperSource[], bases: readonly string[], cwd: string): TSourceReach {
	const imports = new Map<string, string[]>();
	const resolved = new Map<string, string[]>();
	const closureOf = (starts: readonly string[]): Set<string> => {
		const reached = new Set<string>();
		const queue = [...starts];
		for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
			if (reached.has(file)) continue;
			reached.add(file);
			if (!isSource(file)) continue;
			const named = imports.get(file) ?? importedFiles(file, resolved);
			imports.set(file, named);
			queue.push(...named);
		}
		return reached;
	};
	const closures = steppers.map(({ key, entry, pages: loads }) => {
		const resolved = entry.startsWith(".") ? path.resolve(cwd, entry) : getModuleLocation(entry);
		const moduleDir = moduleRootOf(whereItIs(resolved));
		const source = moduleDir === undefined ? undefined : toSourceFile(resolved, moduleDir);
		const starts = source !== undefined ? [source] : moduleDir === undefined ? [] : tsFilesUnder(sourcesOf(moduleDir));
		return { key, loads, files: closureOf(starts) };
	});
	const located = heldBases(bases, cwd);
	const featureDirs = located.map((base) => path.join(base, FEATURES_DIR)).filter((dir) => nodeFS.existsSync(dir));
	const featureDirOf = (file: string) => featureDirs.find((dir) => file.startsWith(`${dir}${path.sep}`));
	const backgroundDirs = located.map((base) => path.join(base, BACKGROUNDS_DIR));
	const isBackground = (file: string) => backgroundDirs.some((dir) => file.startsWith(`${dir}${path.sep}`));
	const under = located.flatMap((base) => tsFilesUnder(base));
	const fromBases = closureOf(under.filter((file) => featureDirOf(file) === undefined && !isBackground(file)));
	const backgrounds = closureOf(under.filter(isBackground));
	// A feature's reach holds what its file imports and not the file, whose digest a caller holds apart.
	const features = new Map<string, Set<string>>();
	for (const file of under) {
		const dir = featureDirOf(file);
		if (dir === undefined) continue;
		const at = featurePathOf(dir, file);
		if (features.has(at)) throw new Error(sameFeaturePathRefusal(at));
		features.set(at, new Set([...closureOf([file])].filter((reached) => reached !== file)));
	}
	const walked = [...closures.map(({ files }) => files), fromBases, backgrounds, ...features.values(), under];
	const reachedDirs = new Set(walked.flatMap((files) => [...files].map((file) => path.dirname(file))));
	const bundling = new Set([...reachedDirs].flatMap((dir) => [moduleRootOf(dir)].filter((found) => found !== undefined)));
	const built = closures.some(({ loads }) => loads)
		? [...bundling].filter((dir) => nodeFS.existsSync(path.join(dir, BUNDLE_SCRIPT))).map((dir) => ({ dir, outputs: bundleOutputs(dir, cwd) }))
		: [];
	const unbuilt = built.flatMap(({ dir, outputs }) => (outputs === undefined ? tsFilesUnder(sourcesOf(dir)) : []));
	const bundles = new Map<string, Set<string>>();
	const served = new Map<string, string[]>();
	for (const { key, name, files } of built.flatMap(({ outputs }) => (outputs === undefined ? [] : outputs))) {
		bundles.set(key, new Set([...(bundles.get(key) ?? []), ...files]));
		served.set(name, [...new Set([...(served.get(name) ?? []), key])]);
	}
	return {
		steppers: new Map(closures.map(({ key, loads, files }) => [key, loads ? new Set([...files, ...unbuilt]) : files])),
		bases: fromBases,
		features,
		backgrounds,
		bundles,
		served,
	};
}

/**
 * Returns the paths that contain a group's dependencies. They are the feature bases, the source directory of each
 * listed stepper's module, the source directory of each linked package in those modules' `dependencies` transitively,
 * and each `dependsOn` path. Each path appears once as an absolute real path, in sorted order. A relative base and a
 * stepper named by a relative path resolve against `cwd`. A run started in `cwd` resolves a relative stepper path the
 * same way. A `dependsOn` path resolves against `configDir`, and a `dependsOn` export named by its package is found from
 * `configDir`. A caller that computes the roots for a run started in another directory passes that directory as `cwd`.
 * Throws where a `dependsOn` path doesn't exist, where a module's tsconfig.json isn't valid JSON, or where a declared
 * rootDir doesn't exist.
 */
export function dependencyRoots(specl: TSpecl, bases: readonly string[], configDir: string, cwd: string): string[] {
	const roots = new Set(heldBases(bases, cwd));
	const modules = new Set<string>();
	const follow = (moduleDir: string): void => {
		if (modules.has(moduleDir)) return;
		modules.add(moduleDir);
		roots.add(sourcesOf(moduleDir));
		for (const depended of dependedModules(moduleDir)) follow(depended);
	};
	for (const entry of specl.steppers) {
		if (typeof entry !== "string") continue; // A remote stepper runs in another instance. That instance verifies its own dependencies.
		const root = moduleRootOf(whereItIs(entry.startsWith(".") ? path.resolve(cwd, entry) : getModuleLocation(entry)));
		if (root !== undefined) follow(root);
	}
	for (const dep of specl.dependsOn ?? []) {
		const at = namesPackage(dep) ? packageLocation(dep, configDir, nodeFS) : path.resolve(configDir, dep);
		if (!nodeFS.existsSync(at)) throw new Error(dependsOnMissingRefusal(dep, at));
		roots.add(nodeFS.realpathSync(at));
	}
	return [...roots].sort();
}

const execGit = promisify(execFile);
/** The most output git returns at once. */
const GIT_OUTPUT_BYTES = 64 * 1024 * 1024;

/** Runs git with the given arguments in a directory, off the event loop, and returns its standard output, writing `input` to its
 *  standard input where it is given. Standard error is piped rather than inherited, so a caller reads it from the thrown error. */
async function git(dir: string, args: string[], input?: string): Promise<string> {
	const running = execGit("git", args, { cwd: dir, encoding: UTF8, maxBuffer: GIT_OUTPUT_BYTES, env: gitEnv() });
	if (input !== undefined) running.child.stdin?.end(input);
	return (await running).stdout;
}

/** Returns the top-level directory of the repository that contains a directory. Returns undefined where the directory
 *  isn't in a checkout, or the host has no git. Throws where git fails in a checkout. An undefined result for that failure would make every group
 *  run without consulting its record and wouldn't report the failure. */
export function repositoryTop(dir: string, hashed: TRootHashes = rootHashes()): Promise<string | undefined> {
	const known = hashed.tops.get(dir);
	if (known !== undefined) return known;
	const read = readRepositoryTop(dir);
	hashed.tops.set(dir, read);
	return read;
}

async function readRepositoryTop(dir: string): Promise<string | undefined> {
	if (checkoutOf(dir) === undefined || !gitIsInstalled()) return undefined;
	try {
		return (await git(dir, ["rev-parse", "--show-toplevel"])).trim();
	} catch (err: unknown) {
		const parsedErr = GitStderrSchema.safeParse(err);
		const said = parsedErr.success ? String(parsedErr.data.stderr ?? "").trim() : "";
		throw new Error(`${gitRevParseFailedSaid(dir)}, so its dependency state can't be read. Check that the directory exists and that git runs there: ${said || errorDetail(err)}`);
	}
}

type TRepositoryFile = { file: string; digest: string };
type TRepositoryRead = { top: string; rel: string; files: TRepositoryFile[] };

/** The files of roots and the tops of repositories a caller has read, so a caller that reads the state of many groups hashes each root once
 *  and resolves each directory's repository once. A caller holds one for as long as a root's files are taken as the first read left them. */
export type TRootHashes = {
	roots: Map<string, Promise<TRepositoryRead | undefined>>;
	tops: Map<string, Promise<string | undefined>>;
	listings: Map<string, Promise<TRepositoryFile[]>>;
};

/** Returns an empty record of hashed roots. */
export const rootHashes = (): TRootHashes => ({ roots: new Map(), tops: new Map(), listings: new Map() });

/** Reads the files of a root as `readRepositoryFiles` does, other than those under an `excluded` directory, taking the root's files from
 *  `hashed` where it holds them. Each root is read whole, so groups that exclude other directories share the read. */
async function repositoryFiles(root: string, excluded: readonly string[] | undefined, hashed: TRootHashes): Promise<TRepositoryRead | undefined> {
	let read: Promise<TRepositoryRead | undefined> | undefined = hashed.roots.get(root);
	if (read === undefined) {
		read = readRepositoryFiles(root, hashed);
		hashed.roots.set(root, read);
	}
	const held = await read;
	if (held === undefined || excluded === undefined) return held;
	return { ...held, files: held.files.filter(({ file }) => !excluded.some((dir) => path.join(held.top, file).startsWith(`${dir}${path.sep}`))) };
}

/** Returns true for a path that `git hash-object --stdin-paths` can't read from a line. That command reads one path per
 *  line and unquotes a line that begins with a quotation mark. */
const unnameable = (file: string): boolean => file.includes("\n") || file.startsWith('"');

/** Returns the path and the working-tree content digest of each file of the repository at `top` that it tracks or would track, in order. A
 *  symbolic link's digest is its target path. A listed directory is a nested repository or a submodule, which the result skips, because that
 *  directory's own repository holds its content. The result excludes the files an actuality writes about itself. */
async function readTopFiles(top: string): Promise<TRepositoryFile[]> {
	const files: string[] = [];
	const links: TRepositoryFile[] = [];
	for (const file of (await git(top, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"])).split("\0")) {
		if (file.length === 0 || path.basename(file) === ACTUALITIES_FILE) continue;
		let stat: nodeFS.Stats;
		try {
			stat = nodeFS.lstatSync(path.join(top, file));
		} catch {
			continue; // A file in the index and missing from the working tree is a deletion. Its absence from the result records the deletion.
		}
		if (stat.isSymbolicLink()) links.push({ file, digest: `link ${nodeFS.readlinkSync(path.join(top, file))}` });
		else if (stat.isFile()) files.push(file);
	}
	const plain = files.filter((f) => !unnameable(f));
	// A filter is a program the repository's own configuration names, and the digest is of the file's content.
	const digests = plain.length ? (await git(top, ["hash-object", "--no-filters", "--stdin-paths"], `${plain.join("\n")}\n`)).trim().split("\n") : [];
	const out = plain.map((file, i) => ({ file, digest: itemAt(digests, i) }));
	for (const file of files.filter(unnameable)) out.push({ file, digest: sha256(nodeFS.readFileSync(path.join(top, file))) });
	return [...out, ...links].sort((a, b) => (a.file < b.file ? -1 : 1));
}

/** Returns the root's repository's top, the root's path relative to it, and the path and the working-tree content digest of each file
 *  at or under the root, a file or a directory, that its repository tracks or would track, from the files of the repository `hashed` holds.
 *  Returns undefined where the root isn't in a repository. */
async function readRepositoryFiles(root: string, hashed: TRootHashes): Promise<TRepositoryRead | undefined> {
	const dir = nodeFS.existsSync(root) && !nodeFS.statSync(root).isDirectory() ? path.dirname(root) : root;
	const top = await repositoryTop(dir, hashed);
	if (top === undefined) return undefined;
	const rel = path.relative(top, root);
	let listing = hashed.listings.get(top);
	if (listing === undefined) {
		listing = readTopFiles(top);
		hashed.listings.set(top, listing);
	}
	const within = rel === "" ? "" : `${rel}${path.sep}`;
	return { top, rel, files: (await listing).filter(({ file }) => file === rel || file.startsWith(within)) };
}

/** The SHA-256 of each file's content digest and its path from its repository's top, in order. */
const digestOfFiles = (files: readonly TRepositoryFile[]): string => sha256(files.map(({ file, digest }) => `${digest} ${file}\n`).join(""));

/**
 * Returns the digest of each source a feature can read: each root by its path relative to its repository's top, each stepper
 * of `reach` by its key, the imports of each feature source of `reach` by `featureImportsKey` of its path, and the sources of each
 * bundle output of `reach` by its key. A digest is the SHA-256 of
 * the path and the content digest of each file it holds. A root's digest leaves out each file under an `excluded` directory, whose digest a
 * caller holds apart. A stepper's digest holds each file of a root that its reach holds. A root's digest, which every feature reads, holds
 * each of its files that isn't a source, and each source the bases reach and no stepper does; a root whose sources nothing reaches holds
 * every file. A feature's imports hold each file of a root that the feature's file reaches and neither a stepper nor the bases do. A source
 * that the backgrounds alone reach is in no digest here: `sourcesDigest` states the backgrounds' sources, and a caller holds the digest of
 * the lines they expand to. A source nothing reaches isn't read. A checkout at another directory
 * gives the same digests. Throws where git fails in a root for a reason other than a missing repository, and where two sources have one key.
 *
 * A caller that passes `hashed` reads each repository once across its calls. Returns undefined where a root's state can't be read. Undefined is an unknown state and differs from an empty state.
 * A root's state can't be read where the root isn't in a repository or doesn't contain a file its repository tracks or
 * would track. An installed module that the repository ignores is such a root. A group that depends on such a root
 * runs every time, rather than never.
 */
export async function dependencyState(roots: readonly string[], reach: TSourceReach, excluded?: readonly string[], hashed = rootHashes()): Promise<TDigest | undefined> {
	// Each root's files are read at once, and digested in the roots' order.
	const read = await Promise.all(roots.map(async (root) => ({ held: await repositoryFiles(root, excluded, hashed), whole: await repositoryFiles(root, undefined, hashed) })));
	const closed = new Set([...reach.steppers.values(), ...reach.bundles.values()].flatMap((files) => [...files]));
	const reached = new Set([...closed, ...reach.bases, ...reach.backgrounds, ...[...reach.features.values()].flatMap((files) => [...files])]);
	const listed = new Map<string, TRepositoryFile>();
	const digests: TDigest = {};
	const hold = (key: string, digest: string) => {
		if (digests[key] !== undefined) throw new Error(sameSourceKeyRefusal(key));
		digests[key] = digest;
	};
	const inOrder = (files: Iterable<string>) => [...files].flatMap((file) => [listed.get(file)].filter((one) => one !== undefined)).sort((a, b) => (a.file < b.file ? -1 : 1));
	for (const { held, whole } of read) {
		if (held === undefined || whole === undefined || held.files.length === 0) return undefined;
		const absOf = ({ file }: TRepositoryFile) => path.join(held.top, file);
		// A feature's file may import a source in a features directory, which a root's own digest leaves out.
		for (const file of whole.files) listed.set(absOf(file), file);
		const narrowed = held.files.some((file) => reached.has(absOf(file)));
		const common = narrowed ? held.files.filter((file) => !isSource(file.file) || (reach.bases.has(absOf(file)) && !closed.has(absOf(file)))) : held.files;
		hold(path.join(".", held.rel), digestOfFiles(common));
	}
	for (const [key, files] of [...reach.steppers, ...reach.bundles]) hold(key, digestOfFiles(inOrder(files)));
	for (const [at, files] of reach.features) {
		const own = [...files].filter((file) => !closed.has(file) && !reach.bases.has(file));
		hold(featureImportsKey(at), digestOfFiles(inOrder(own)));
	}
	return digests;
}

/** Returns the digest of the content of `files`, each by its path from `from`, in order, so a checkout at another directory gives the same
 *  digest. It reads each file where it is, whether or not a dependency root holds it. */
export const sourcesDigest = (files: Iterable<string>, from: string): string =>
	sha256(
		[...files]
			.map((file) => `${sha256(nodeFS.readFileSync(file))} ${path.relative(from, file)}\n`)
			.sort()
			.join(""),
	);

/** Each base's features directory that exists, as a real path, and the content digest of each feature file under them by its path
 *  from its base, as a feature's result states it, such as `/features/login.feature`. A feature's own source is then evidence about that
 *  feature alone, and the state of the bases leaves these files out. Returns undefined where a directory's files can't be read, and
 *  throws where two bases hold a feature at one path, since one digest would replace the other. */
export async function featureSources(bases: readonly string[], cwd: string, hashed = rootHashes()): Promise<{ dirs: string[]; digests: Record<string, string> } | undefined> {
	const dirs = heldBases(bases, cwd)
		.map((base) => path.join(base, FEATURES_DIR))
		.filter((dir) => nodeFS.existsSync(dir));
	const read = await Promise.all(dirs.map(async (dir) => ({ dir, held: await repositoryFiles(dir, undefined, hashed) })));
	const digests: Record<string, string> = {};
	for (const { dir, held } of read) {
		if (held === undefined) return undefined;
		for (const { file, digest } of held.files) {
			const at = `/${path.relative(path.dirname(dir), path.join(held.top, file))}`;
			if (digests[at] !== undefined) throw new Error(sameFeaturePathRefusal(at));
			digests[at] = digest;
		}
	}
	return { dirs, digests };
}
