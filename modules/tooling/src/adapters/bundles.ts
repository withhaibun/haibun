/**
 * The browser bundles of repositories, built from one definition each. A repository lists its bundles by group in a
 * `bundles.ts` that runs as the build script (`node <bundles.ts> <group>...`, `--watch` to rebuild on change) and that its
 * bundle test reads, so the test measures what the build writes. Every build writes its declared files beside its outputs and its metafile, and resolves each package to one copy
 * and zod's locales to English alone (PF25). A bundle may name the tests that read its built outputs: `testsForChangedSources` gives what a
 * changed source selects, reading the reachability a build leaves in its metafile, since a test of an artifact imports nothing of what the artifact holds.
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { build, context, type BuildOptions, type Metafile, type Plugin } from "esbuild";
import * as z from "zod";
import { BUDGET_FINDING, type TBundle, type TBundleSizes } from "../domains/bundle.ts";

export { BUDGET_FINDING, BUDGET_FIX, HAIBUN_SOURCE, type TBundle, type TBundleSizes } from "../domains/bundle.ts";

const KIB = 1024;
/** The folder of an installed package within a resolved path, and its name. */
const PACKAGE_DIR = /^(?<dir>.*[\\/]node_modules[\\/](?<name>@[^\\/]+[\\/][^\\/]+|[^\\/]+))[\\/]/;
/** zod's index of its locales, which its namespace exports whole, so an import of `z` would carry all 53. */
const ZOD_LOCALES = /[\\/]zod[\\/]v4[\\/]locales[\\/]index\.js$/;
/** A locale of zod in a metafile's inputs, by its file name. */
const ZOD_LOCALE_INPUT = /node_modules\/zod\/v4\/locales\/(?<locale>[^/]+)\.js$/;
const ENGLISH = "en";
const RESOLVED_FROM_ROOT = "resolvedFromRoot";
const METAFILES = "build/metafiles";
const WATCH = "--watch";

/** The installed package a path is in, or undefined for a path outside every `node_modules`. */
const packageOf = (path: string): { dir: string; name: string } | undefined => {
	const groups = PACKAGE_DIR.exec(path)?.groups;
	return groups?.dir === undefined || groups.name === undefined ? undefined : { dir: groups.dir, name: groups.name };
};
const PackageVersionSchema = z.object({ version: z.string() });
const versionOf = (dir: string): string => PackageVersionSchema.parse(JSON.parse(readFileSync(join(dir, "package.json"), "utf-8"))).version;

/**
 * Resolves a package that a source file outside the root imports (a linked repository's source, such as haibun's beside an application)
 * from the root, where the root installs it too, so a bundle holds one copy of zod and lit instead of one from each repository.
 * A package that only the linked repository installs resolves where it is. Two installed versions fail the build, since one copy
 * of either would serve code written against the other.
 */
const onePackageCopy = (root: string): Plugin => ({
	name: "one-package-copy",
	setup(builder) {
		builder.onResolve({ filter: /^[^./]/ }, async (args) => {
			const outsideRoot = !args.importer.startsWith(root + sep) && packageOf(args.importer) === undefined;
			if (args.kind === "entry-point" || args.pluginData?.[RESOLVED_FROM_ROOT] === true || !outsideRoot) return undefined;
			const fromRoot = await builder.resolve(args.path, { kind: args.kind, resolveDir: root, importer: args.importer, pluginData: { [RESOLVED_FROM_ROOT]: true } });
			if (fromRoot.errors.length > 0) return undefined;
			const fromImporter = await builder.resolve(args.path, { kind: args.kind, resolveDir: args.resolveDir, importer: args.importer, pluginData: { [RESOLVED_FROM_ROOT]: true } });
			const [rootPackage, importerPackage] = [packageOf(fromRoot.path), packageOf(fromImporter.path)];
			if (rootPackage !== undefined && importerPackage !== undefined && rootPackage.dir !== importerPackage.dir) {
				const [rootVersion, importerVersion] = [versionOf(rootPackage.dir), versionOf(importerPackage.dir)];
				if (rootVersion !== importerVersion)
					return {
						errors: [
							{
								text: `${args.importer} imports ${rootPackage.name} ${importerVersion} from ${importerPackage.dir}, and ${root} installs ${rootVersion}. Install one version in both repositories, then build again.`,
							},
						],
					};
			}
			return fromRoot;
		});
	},
});

/** Resolves zod's index of locales to English alone, the locale zod sets for itself. */
const zodEnglishLocale: Plugin = {
	name: "zod-english-locale",
	setup(builder) {
		builder.onResolve({ filter: /\/locales\/index\.js$/ }, async (args) => {
			if (args.pluginData?.[ZOD_LOCALES.source] === true) return undefined;
			const resolved = await builder.resolve(args.path, { kind: args.kind, resolveDir: args.resolveDir, importer: args.importer, pluginData: { [ZOD_LOCALES.source]: true } });
			if (!ZOD_LOCALES.test(resolved.path)) return resolved;
			return { path: resolved.path, namespace: zodEnglishLocale.name };
		});
		builder.onLoad({ filter: /.*/, namespace: zodEnglishLocale.name }, (args) => ({
			contents: `export { default as ${ENGLISH} } from "./${ENGLISH}.js";`,
			resolveDir: dirname(args.path),
			loader: "js",
		}));
	},
};

/** The packages of three-forcegraph's ngraph engine. A page's graph runs the library's d3 engine, which `forceEngine` "d3"
 *  selects, so a bundle doesn't hold the ngraph engine's 31 KiB. */
const NGRAPH_ENGINE = /^ngraph\.(graph|forcelayout)$/;

/** Resolves each package of three-forcegraph's ngraph engine to a call that refuses, naming the engine a page runs. */
const d3EngineAlone: Plugin = {
	name: "d3-engine-alone",
	setup(builder) {
		builder.onResolve({ filter: NGRAPH_ENGINE }, (args) => ({ path: args.path, namespace: d3EngineAlone.name }));
		builder.onLoad({ filter: /.*/, namespace: d3EngineAlone.name }, (args) => ({
			contents: `export default () => { throw new Error("${args.path} isn't in this bundle, which includes only the d3 engine of three-forcegraph. Set forceEngine to \\"d3\\""); };`,
			loader: "js",
		}));
	},
};

/** Resolves `polished`, which 3d-force-graph-vr reads a background colour's alpha with and makes it opaque with, to those
 *  two functions over tinycolor2, the colour library three-forcegraph bundles, so a bundle doesn't hold polished's 11 KiB. */
const oneColourLibrary: Plugin = {
	name: "one-colour-library",
	setup(builder) {
		builder.onResolve({ filter: /^polished$/ }, (args) => ({ path: args.path, namespace: oneColourLibrary.name, pluginData: args.resolveDir }));
		builder.onLoad({ filter: /.*/, namespace: oneColourLibrary.name }, (args) => ({
			contents: `import tinycolor from "tinycolor2";
export const parseToRgb = (color) => ({ alpha: tinycolor(color).getAlpha() });
export const opacify = (amount, color) => { const c = tinycolor(color); return c.setAlpha(Math.min(1, c.getAlpha() + amount)).toRgbString(); };`,
			loader: "js",
			resolveDir: args.pluginData,
		}));
	},
};

/** Resolves `aframe-extras`, which 3d-force-graph-vr imports whole for the movement controls of its camera, to its controls,
 *  so a bundle doesn't hold its model loaders, its pathfinding, its primitives and its other components, about 110 KiB. */
const extrasControlsAlone: Plugin = {
	name: "extras-controls-alone",
	setup(builder) {
		builder.onResolve({ filter: /^aframe-extras$/ }, (args) => builder.resolve("aframe-extras/controls/index.js", { kind: args.kind, resolveDir: args.resolveDir }));
	},
};

/** Resolves `pako`, which http-signature-zcap-invoke gzips a delegated capability with, to its deflate half, so a bundle
 *  doesn't hold the inflate code a page doesn't call. */
const gzipAlone: Plugin = {
	name: "gzip-alone",
	setup(builder) {
		builder.onResolve({ filter: /^pako$/ }, (args) => ({ path: args.path, namespace: gzipAlone.name, pluginData: args.resolveDir }));
		builder.onLoad({ filter: /.*/, namespace: gzipAlone.name }, (args) => ({
			contents: `import { gzip } from "pako/lib/deflate.js";\nexport default { gzip };`,
			loader: "js",
			resolveDir: args.pluginData,
		}));
	},
};

/** Resolves `entities`, which markdown-it decodes a character reference with, to its decoding half, so a bundle doesn't hold
 *  the encoding tables a page doesn't call, about 23 KiB. A package that imports `entities` for more than decoding resolves
 *  it whole. */
const decodeAlone: Plugin = {
	name: "decode-alone",
	setup(builder) {
		builder.onResolve({ filter: /^entities$/ }, (args) =>
			args.importer.includes(`${sep}markdown-it${sep}`) ? builder.resolve("entities/lib/decode.js", { kind: args.kind, resolveDir: args.resolveDir }) : undefined,
		);
	},
};

/** Where on another host an installed package loads from, by package: A-Frame's inspector, its Draco decoder, its fonts and
 *  its icon, and troika's font lookup, which a page of shu's reads from its own instance. A bundle test refuses an address no entry names. */
const LOADED_FROM_ELSEWHERE: Readonly<Record<string, readonly string[]>> = {
	aframe: ["unpkg.com", "www.gstatic.com", "cdn.aframe.io", "aframe.io/images"],
	"troika-three-text": ["cdn.jsdelivr.net"],
};
/** What stands in place of each: an address that names what it replaced and that a browser requests from no host. */
const LEFT_OUT = "about:invalid#";

/** Leaves the address of another host out of each package that loads from one, so a bundle's code holds no such
 *  address. */
const nothingFromElsewhere: Plugin = {
	name: "nothing-from-elsewhere",
	setup(builder) {
		const packages = Object.keys(LOADED_FROM_ELSEWHERE).join("|");
		builder.onLoad({ filter: new RegExp(`[\\\\/]node_modules[\\\\/](?:${packages})[\\\\/].*\\.m?js$`) }, ({ path }) => {
			const elsewhere = LOADED_FROM_ELSEWHERE[packageOf(path)?.name ?? ""] ?? [];
			return { contents: elsewhere.reduce((text, at) => text.replaceAll(`https://${at}/`, LEFT_OUT), readFileSync(path, "utf8")), loader: "js" };
		});
	},
};

/** A dynamic import of a module a source names by a literal path. A type that names a module's export
 *  (`import("x").T`, `typeof import("x")`) isn't a load, and is left as it is. */
const LAZY_IMPORT = /(?<!typeof\s+)\bimport\(\s*(["'])([^"']+)\1\s*\)(?!\s*\.(?!then\b))/g;
/** A load of a module for what it defines, whose value the source discards. */
const LOADED_FOR_EFFECT = /\.then\(\s*\(\)\s*=>\s*undefined\s*\)/y;
/** A TypeScript source, which may load a module lazily; a package's own sources are left as they are. */
const TS_SOURCE = /\.ts$/;

/**
 * Loads each module a source loads lazily statically, for a single-file bundle. A single-file bundle already holds every
 * module it loads, so a lazy load there only adds the initializer esbuild wraps around each module the load reaches,
 * the modules they share among them. The source's `import("x")` reads a namespace it imports statically instead, which
 * is the value the lazy load resolves to, so the source reads the same either way. A load the source makes for what the
 * module defines, `import("x").then(() => undefined)`, imports the module for its effect alone, so the bundle doesn't
 * build a namespace the source discards.
 */
export const lazyLoadsStatic: Plugin = {
	name: "lazy-loads-static",
	setup(builder) {
		builder.onLoad({ filter: TS_SOURCE }, (args) => {
			if (packageOf(args.path) !== undefined) return undefined;
			const source = readFileSync(args.path, "utf8");
			if (!source.includes("import(")) return undefined;
			const statements: string[] = [];
			let contents = "";
			let from = 0;
			for (const match of source.matchAll(LAZY_IMPORT)) {
				const path = JSON.stringify(match[2]);
				const end = match.index + match[0].length;
				LOADED_FOR_EFFECT.lastIndex = end;
				const effect = LOADED_FOR_EFFECT.exec(source);
				const name = `__lazilyLoaded${statements.length}`;
				statements.push(effect === null ? `import * as ${name} from ${path};` : `import ${path};`);
				contents += `${source.slice(from, match.index)}${effect === null ? `Promise.resolve(${name})` : "Promise.resolve(undefined)"}`;
				from = effect === null ? end : LOADED_FOR_EFFECT.lastIndex;
			}
			return { contents: `${statements.join("\n")}\n${contents}${source.slice(from)}`, loader: "ts" };
		});
	},
};

/** The plugin that writes a build's files, which a build within another doesn't. */
const WRITES_BESIDE = "write-files-and-metafile";
/** A module that stands for the code of a worker, and the path it states of the worker's entry, from itself. */
const [WORKER_SOURCE, WORKER_ENTRY] = [/[\\/][\w-]+\.worker-source\.[jt]s$/, /WORKER_ENTRY = "([^"]+)"/];
/** The refusal of a module named for a worker's code that doesn't state which worker. */
export const workerEntryRefusal = (path: string): string =>
	`${path} doesn't state the worker it holds the code of. Declare WORKER_ENTRY in it, the path of the worker's entry from it.`;

/** Writes the code of a worker, with what it imports, as the text that the module standing for it returns, so a bundle starts the worker from the text it holds, wherever the page was opened from. The
 *  build's metafile states each source the worker read, as it does the bundle's own. */
export const workerSources: Plugin = {
	name: "worker-sources",
	setup(builder) {
		const read: Metafile["inputs"][] = [];
		builder.onLoad({ filter: WORKER_SOURCE }, async ({ path }) => {
			const entry = WORKER_ENTRY.exec(readFileSync(path, "utf8"))?.[1];
			if (entry === undefined) return { errors: [{ text: workerEntryRefusal(path) }] };
			const { absWorkingDir, tsconfig, target, minify, conditions, define, plugins } = builder.initialOptions;
			const own = { absWorkingDir, tsconfig, target, minify, conditions, define, plugins: plugins?.filter(({ name }) => name !== WRITES_BESIDE) };
			const { metafile, outputFiles, errors } = await build({
				...own,
				entryPoints: [join(dirname(path), entry)],
				bundle: true,
				format: "iife",
				platform: "browser",
				write: false,
				metafile: true,
			});
			read.push(metafile.inputs);
			const watchFiles = Object.keys(metafile.inputs).map((input) => resolve(absWorkingDir ?? ".", input));
			return { errors, contents: `export const workerSource = () => ${JSON.stringify(outputFiles.map(({ text }) => text).join(""))};`, loader: "js", watchFiles };
		});
		builder.onEnd(({ metafile }) => {
			if (metafile !== undefined) for (const inputs of read) metafile.inputs = { ...inputs, ...metafile.inputs };
		});
	},
};

const [PRODUCTION, DEVELOPMENT] = ["production", "development"];

/** Carries the build's NODE_ENV into a bundle: production where the process that builds states it, and development for every other value, as core's `isDev` reads it. A bundle that a test builds is
 *  therefore the one that its script builds, in place of esbuild's choice by minification. */
export const nodeEnvDefine = (): Record<string, string> => ({ "process.env.NODE_ENV": JSON.stringify(process.env.NODE_ENV === PRODUCTION ? PRODUCTION : DEVELOPMENT) });

/** The options that build a bundle of the repository at `root` for a browser. The build reads the root's tsconfig for each file it
 *  compiles: esbuild's lookup of each file's own tsconfig resolves it apart from one build to the next, and a module states "use
 *  strict" where the tsconfig read for it is strict, so two builds of the same inputs would differ. */
const bundleOptions = (root: string, bundle: TBundle): BuildOptions & { metafile: true; plugins: Plugin[] } => ({
	absWorkingDir: root,
	tsconfig: join(root, "tsconfig.json"),
	entryPoints: bundle.entryPoints,
	outdir: bundle.outdir,
	format: "esm",
	splitting: bundle.splitting !== false,
	...(bundle.splitting === false ? {} : { chunkNames: `${bundle.splitting.chunkDir}/[name]-[hash]` }),
	sourcemap: bundle.sourcemap ? "linked" : false,
	bundle: true,
	platform: "browser",
	target: "es2022",
	minify: true,
	conditions: bundle.conditions === undefined ? [] : [...bundle.conditions],
	define: nodeEnvDefine(),
	plugins: [
		onePackageCopy(root),
		zodEnglishLocale,
		d3EngineAlone,
		oneColourLibrary,
		extrasControlsAlone,
		gzipAlone,
		decodeAlone,
		nothingFromElsewhere,
		workerSources,
		...(bundle.splitting === false ? [lazyLoadsStatic] : []),
	],
	metafile: true,
	logLevel: "warning",
});

/** Where a build writes its metafile: in the repository's ignored `build/metafiles/`, apart from its outputs, in the folder of
 *  its `outdir` and named for its first entry, so two builds of the same entries keep one each. */
const metafilePath = (root: string, bundle: TBundle): string => {
	const [first] = bundle.entryPoints;
	if (first === undefined) throw new Error(`the bundle in ${root} that writes to ${bundle.outdir} has no entry point. Add one to it in bundles.ts.`);
	return join(root, METAFILES, bundle.outdir, `${first.out}.meta.json`);
};

/** What a bundle writes beside its outputs, by file name, with its contents: the files it declares, and those it copies from the root. */
export function besideFiles(root: string, bundle: TBundle): Record<string, string> {
	const copied = bundle.copies === undefined ? [] : Object.entries(bundle.copies).map(([name, from]) => [name, readFileSync(join(root, from), "utf8")]);
	return { ...bundle.files, ...Object.fromEntries(copied) };
}

/** The plugin that writes a build's metafile, its declared files and its copied files beside its outputs. */
const writesBeside = (root: string, bundle: TBundle): Plugin => ({
	name: WRITES_BESIDE,
	setup(builder) {
		builder.onEnd(({ metafile }) => {
			if (metafile === undefined) return;
			const at = metafilePath(root, bundle);
			mkdirSync(dirname(at), { recursive: true });
			writeFileSync(at, JSON.stringify(metafile));
			for (const [name, contents] of Object.entries(besideFiles(root, bundle))) writeFileSync(join(root, bundle.outdir, name), contents);
		});
	},
});

/** The options that build `bundle` to disk: what a build of a browser needs, with its files and metafile written beside its outputs. */
const diskBuildOptions = (root: string, bundle: TBundle): BuildOptions => {
	const options = bundleOptions(root, bundle);
	return { ...options, plugins: [...options.plugins, writesBeside(root, bundle)] };
};

/** Empties the chunks of each splitting build: a build names its chunks by their content, and a page loads only the present build's chunks. */
function clearChunks(root: string, bundles: readonly TBundle[]): void {
	for (const { outdir, splitting } of bundles) if (splitting !== false) rmSync(join(root, outdir, splitting.chunkDir), { recursive: true, force: true });
}

/** Builds each bundle and writes its files and its metafile, or, with `watch`, rebuilds each as its sources change. */
async function buildBundles(root: string, bundles: readonly TBundle[], watch: boolean): Promise<void> {
	if (!watch) {
		clearChunks(root, bundles);
		await Promise.all(bundles.map((bundle) => build(diskBuildOptions(root, bundle))));
		return;
	}
	const contexts = await Promise.all(bundles.map((bundle) => context(diskBuildOptions(root, bundle))));
	await Promise.all(contexts.map((ctx) => ctx.watch()));
}

/** Runs a repository's `bundles.ts` as its build script: it builds the groups its arguments name, and `--watch` rebuilds them
 *  as their sources change. A `bundle:watch` script also runs under Node's own `--watch`, which starts it again as this module or
 *  a repository's declarations change, so each build is made by the code that the checkout holds. */
export async function runBundleScript(root: string, groups: Readonly<Record<string, readonly TBundle[]>>): Promise<void> {
	const named = process.argv.slice(2).filter((arg) => arg !== WATCH);
	const unknown = named.filter((name) => !(name in groups));
	if (named.length === 0 || unknown.length > 0)
		throw new Error(
			`${process.argv[1]} ${unknown.length > 0 ? `has no group named ${unknown.join(", ")}` : "was given no group to build"}. Pass one or more of these as arguments: ${Object.keys(groups).join(", ")}.`,
		);
	const bundles = Object.entries(groups).flatMap(([name, group]) => (named.includes(name) ? group : []));
	await buildBundles(root, bundles, process.argv.includes(WATCH));
}

/** An esbuild failure, with each error and the file that holds it. */
const BuildFailureSchema = z.object({ errors: z.array(z.object({ text: z.string(), location: z.object({ file: z.string() }).nullable().optional() })).optional() });
/** The metafile a build writes: every file it read, by its path from the build's root, beside the outputs and their bytes it also records. */
const MetafileInputsSchema = z.object({ inputs: z.record(z.string(), z.unknown()) });

/** Builds a bundle in memory, as its script builds it, and returns its metafile and the text of each output by its path from the
 *  root, or throws each error of the build with the file that holds it. */
export async function buildInMemory(root: string, bundle: TBundle): Promise<{ metafile: Metafile; outputs: Record<string, string> }> {
	try {
		// The measurement states each warning the build gives it, as the build that writes its outputs does: a bundle that grows
		// because of a deprecation passes that to the reader rather than measuring the result quietly.
		const { metafile, outputFiles } = await build({ ...bundleOptions(root, bundle), write: false, logLevel: "warning" });
		return { metafile, outputs: Object.fromEntries(outputFiles.map((file) => [relative(root, file.path), file.text])) };
	} catch (err) {
		const parsed = BuildFailureSchema.safeParse(err);
		const errors = parsed.success ? parsed.data.errors : undefined;
		const why = errors !== undefined && errors.length > 0 ? errors.map((e) => `${e.location?.file ?? root}: ${e.text}`).join("\n") : String(err);
		throw new Error(`the bundle of ${root} didn't build. Correct each of these esbuild errors:\n${why}`, { cause: err });
	}
}

/** Builds each bundle in memory, as its script builds it, and returns what each holds that the options exclude and the KiB that
 *  loading each entry fetches, as a bundle budget records it. */
export async function measureBundles(root: string, bundles: readonly TBundle[]): Promise<{ excluded: string[]; sizes: TBundleSizes }> {
	const measured = await Promise.all(bundles.map(async (bundle) => ({ bundle, metafile: (await buildInMemory(root, bundle)).metafile })));
	return {
		excluded: measured.flatMap(({ metafile }) => excludedInputs(metafile)),
		sizes: Object.fromEntries(measured.flatMap(({ bundle, metafile }) => Object.entries(entrySizes(bundle, metafile)))),
	};
}

/** The sources a build at `root` read, as its metafile states them. An installed package isn't a source a commit changes, so the files below a `node_modules` are left out. */
const sourcesIn = (root: string, { inputs }: z.infer<typeof MetafileInputsSchema>): Set<string> =>
	new Set(
		Object.keys(inputs)
			.filter((input) => !input.split(sep).includes("node_modules"))
			.map((input) => resolve(root, input)),
	);

/** The sources each entry of `bundle` reached at its last build, or undefined where it was never built. */
function lastSources(root: string, bundle: TBundle): Set<string> | undefined {
	const at = metafilePath(root, bundle);
	if (!existsSync(at)) return undefined;
	return sourcesIn(root, MetafileInputsSchema.parse(JSON.parse(readFileSync(at, "utf-8"))));
}

/** The path a link resolves to, or the path itself where nothing stands there. A repository's own folder and the path a build resolved a
 *  module by differ wherever a workspace or a checkout is reached through a link. */
function realPath(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
}

/** Whether `sources` names `file`, by the path itself or by the path its links resolve to. */
const holds = (sources: Set<string>, file: string): boolean => sources.has(file) || sources.has(realPath(file));

/** Whether each file `bundle` writes stands where its last build left it: present, and written after every source that build read. */
function isBuilt(root: string, bundle: TBundle, sources: Set<string> | undefined): boolean {
	if (sources === undefined) return false;
	const outputs = bundle.entryPoints.flatMap(({ out }) => {
		const js = join(root, bundle.outdir, `${out}.js`);
		return bundle.sourcemap ? [js, `${js}.map`] : [js];
	});
	if (outputs.some((out) => !existsSync(out))) return false;
	const built = Math.min(...outputs.map((out) => statSync(out).mtimeMs), statSync(metafilePath(root, bundle)).mtimeMs);
	return [...sources].every((source) => !existsSync(source) || statSync(source).mtimeMs <= built);
}

/** The refusal to build a bundle that loads chunks for a test. */
export const splitBundleRefusal = (outdir: string): string =>
	`a test doesn't write the bundle in ${outdir}, which loads chunks: a server that serves its files would serve those of two builds. Read it with buildInMemory`;

/** Writes the file at `path` whole, so a process that reads it at that time reads what it held before or what it holds after. */
function replaceFile(path: string, contents: string): void {
	const written = `${path}.${process.pid}`;
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(written, contents);
	renameSync(written, path);
}

/** Builds every `bundle` that doesn't stand where its last build left it, as its script builds it, so a test of a built bundle reads what the present sources build and never an earlier
 *  build's bytes. Each is one file, which replaces the one that another process may be reading. */
export async function ensureBuilt(root: string, bundles: readonly TBundle[]): Promise<void> {
	const split = bundles.find(({ splitting }) => splitting !== false);
	if (split !== undefined) throw new Error(splitBundleRefusal(split.outdir));
	const stale = bundles.filter((bundle) => !isBuilt(root, bundle, lastSources(root, bundle)));
	await Promise.all(
		stale.map(async (bundle) => {
			const { metafile, outputs } = await buildInMemory(root, bundle);
			for (const [path, contents] of Object.entries(outputs)) replaceFile(join(root, path), contents);
			for (const [name, contents] of Object.entries(besideFiles(root, bundle))) replaceFile(join(root, bundle.outdir, name), contents);
			replaceFile(metafilePath(root, bundle), JSON.stringify(metafile));
		}),
	);
}

/** The tests that read a built bundle whose entries reach `changed`, as paths from `cwd`, one per line for `vitest related`.
 *  `changed` are paths from `cwd`, as `git diff --cached --name-only` states them. A bundle that declares `testedBy` is read against the metafile
 *  of its last build, and one whose last build didn't read a changed file is built in memory and read again: only a build states what its entries
 *  reached, and a source written since the last build is exactly what a selection must not miss. The built files stay as they are, since a server may be serving them. */
export async function testsForChangedSources(root: string, bundles: readonly TBundle[], changed: readonly string[], cwd: string = process.cwd()): Promise<string[]> {
	const given = changed.filter((file) => file.trim() !== "").map((file) => join(cwd, file));
	const reached = await Promise.all(
		bundles
			.filter((bundle) => (bundle.testedBy?.length ?? 0) > 0)
			.map(async (bundle) => {
				const last = lastSources(root, bundle);
				const sources = last !== undefined && given.every((file) => holds(last, file)) ? last : sourcesIn(root, (await buildInMemory(root, bundle)).metafile);
				return given.some((file) => holds(sources, file)) ? (bundle.testedBy ?? []) : [];
			}),
	);
	return [...new Set(reached.flat())].map((test) => relative(cwd, join(root, test))).sort();
}

/** The bundles whose declared tests name `testFile`, by its path: what a test of a built bundle builds before it reads. */
export function bundlesTestedBy(root: string, bundles: readonly TBundle[], testFile: string): TBundle[] {
	const read = realPath(testFile);
	return bundles.filter((bundle) => (bundle.testedBy ?? []).some((test) => realPath(join(root, test)) === read));
}

/** The bytes an output loads beyond the outputs `seen` already holds: its own and those of each chunk it imports. */
function loadedBytes(metafile: Metafile, output: string, seen: Set<string>): number {
	if (seen.has(output)) return 0;
	seen.add(output);
	const found = metafile.outputs[output];
	if (found === undefined) throw new Error(`the build's metafile imports the chunk ${output} but has no size recorded for it. Build again.`);
	return found.bytes + found.imports.filter((i) => i.kind === "import-statement").reduce((sum, i) => sum + loadedBytes(metafile, i.path, seen), 0);
}

/** Each entry of `bundle` by its output's path from the root, with the KiB that loading it on a page by itself fetches, as a
 *  bundle budget records it: a chunk two entries share counts in each. */
function entrySizes(bundle: TBundle, metafile: Metafile): TBundleSizes {
	const outputs = Object.entries(metafile.outputs);
	return Object.fromEntries(
		bundle.entryPoints.map((entry) => {
			const found = outputs.find(([, output]) => output.entryPoint === entry.in);
			if (found === undefined) throw new Error(`the build's metafile for ${bundle.outdir} has no output for the entry point ${entry.in}. Build again.`);
			return [found[0], { [BUDGET_FINDING]: Math.ceil(loadedBytes(metafile, found[0], new Set()) / KIB) }];
		}),
	);
}

/** What a metafile's inputs hold that the bundle options exclude: a package from two folders, or a locale of zod besides English. */
function excludedInputs(metafile: Metafile): string[] {
	const folders = new Map<string, Set<string>>();
	const locales: string[] = [];
	// The English locale's index, which the plugin writes, is listed under the plugin's namespace.
	for (const input of Object.keys(metafile.inputs).filter((path) => !path.startsWith(`${zodEnglishLocale.name}:`))) {
		const found = packageOf(input);
		const held = found === undefined ? undefined : folders.get(found.name);
		if (held !== undefined && found !== undefined) held.add(found.dir);
		else if (found !== undefined) folders.set(found.name, new Set([found.dir]));
		const locale = ZOD_LOCALE_INPUT.exec(input)?.groups?.locale;
		if (locale !== undefined && locale !== ENGLISH) locales.push(`zod's locale ${locale} (${input})`);
	}
	const duplicated = [...folders].filter(([, dirs]) => dirs.size > 1).map(([name, dirs]) => `${name} from ${[...dirs].join(" and ")}`);
	return [...duplicated, ...locales];
}
