/**
 * Rules for the test groups of a repository and for its first-read documents. A group states its options in its config's `options`
 * and `moduleOptions`, and a script states only its command. A group names what it uses by its package rather than by a
 * parent path or a link. A first-read document names only paths that exist, and its code imports only modules a workspace package
 * exports. A group's actualities file and every baseline are
 * tracked, so each commit holds the measurements of the code it holds, and an actualities file merges by its entries.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import * as ts from "../adapters/typescript-source.js";
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";
import * as z from "zod";
import { itemAt } from "../domains/item-at.js";
import type { TFound } from "./baseline.js";
import { namesWorkspacePackage, resolvedSource, TEST_MODULE, type TPackages } from "./repository-files.js";
import { ACTUALITIES_FILE, ACTUALITIES_MERGE_DRIVER } from "../adapters/dependency-state.js";
import { gitEnv } from "../adapters/listed-files.js";
import { CLI_SCHEMAS, CORE_SCHEMAS, LOGIC_SCHEMAS, SCHEMA_KEY } from "../adapters/schema-href.js";

/** An option of haibun that a script assigns before a command, which a config states instead. */
const OPTION_ASSIGNMENT = /\bHAIBUN_[A-Z0-9_]+(?==)/g;
const PackageScriptsSchema = z.object({ scripts: z.record(z.string(), z.string()).optional() });
/** A markdown link's target, and a file path in backticks. */
const MARKDOWN_LINK = /\]\(([^)\s]+)\)/g;
const QUOTED_PATH = /`((?:\.{1,2}\/)?[\w-]+(?:\/[\w.-]+)+\.(?:md|json|mjs|sh|feature|ts|yml))`/g;
const NOT_A_PATH = /^(?:[a-z][a-z0-9+.-]*:|#|\/)/i;
const GENERATED = /(?:^|\/)(?:build|build-local|node_modules|capture)\//;
/** A module a document's code imports by its package's name, such as `@haibun/core/lib/astepper.js`. */
const PACKAGE_IMPORT = /\bfrom\s+['"]([^'"./][^'"]*)['"]/g;
/** A string of a JSON file that names a path through a parent directory. */
const PARENT_PATH = /"([^"]*\.\.\/[^"]*)"/g;
/** The mode git records for a symbolic link. */
const LINK_MODE = "120000";
/** A kireji feature or background of a group or a service, and a package's code, which a feature names by its package. */
const FEATURE_SOURCE = /\.feature\.ts$|\/(features|backgrounds)\/[^/]+\.ts$/;
const PACKAGE_CODE = /(^|\/)(src|build)\//;
const IMPORTED = /\bfrom\s+["']([^"']+)["']/g;
/** A module a file of code imports: after `from`, as a bare import, or as a dynamic import. */
const IMPORT_SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(?\s*)["']([^"']+)["']/g;
/** A file of code, whose imports are read, and a JSON file, whose relative paths are read. */
const CODE_FILES = ["ts", "tsx", "mts", "js", "mjs", "cjs"].map((extension) => `:(glob)**/*.${extension}`);
const JSON_FILE = ":(glob)**/*.json";
/** A path from the file that names it: `./` or `../`, then the rest. */
const RELATIVE_PATH = /^\.\.?\//;
/** What a pattern of paths, such as a tsconfig's `paths`, matches from: the part before its first wildcard. */
const WILDCARD = /\*.*$/;
/** A config, which lists the steppers it loads and states whether a run reads its .env file. */
const ConfigSchema = z.object({ steppers: z.array(z.unknown()), dotenv: z.boolean().optional() });
/** A baseline that a rule test reads, a long-term tracking file beside a group's actualities file. */
/** The suffix of every baseline file's name. */
const BASELINE_SUFFIX = ".baseline.json";
const BASELINE = `:(glob)**/*${BASELINE_SUFFIX}`;

/** The files git tracks in a repository that match a pattern, or each of several pathspecs, an excluding one among them, by their
 *  paths from the repository root. */
export const trackedFiles = (repository: string, pattern: string | readonly string[]): string[] =>
	execFileSync("git", ["ls-files", "--", ...[pattern].flat()], { cwd: repository, encoding: "utf-8", env: gitEnv() })
		.split("\n")
		.filter(Boolean);

/** Each option of haibun that a script of a tracked package.json assigns before its command, which the config the command reads states
 *  in its `options` or `moduleOptions` instead. */
export function optionAssignments(repository: string): TFound[] {
	return trackedFiles(repository, "*package.json").flatMap((file) =>
		Object.entries(PackageScriptsSchema.parse(JSON.parse(readFileSync(join(repository, file), "utf-8"))).scripts ?? {}).flatMap(([name, script]) =>
			(script.match(OPTION_ASSIGNMENT) ?? []).map((option) => ({ file, finding: `script ${name} states ${option}` })),
		),
	);
}

const PACKAGE_FILES = ":(glob)**/package.json";
const StatedRepositorySchema = z.object({ repository: z.object({ url: z.string().min(1), directory: z.string().optional() }).optional() });

/** Each tracked package.json that doesn't state in npm's `repository` field the URL its repository's top states and its own directory in the repository, which the source link of a
 *  declaration in the package is read from. */
export function unstatedRepositories(repository: string): TFound[] {
	const statedIn = (file: string) => StatedRepositorySchema.parse(jsonOf(repository, file)).repository;
	const files = trackedFiles(repository, PACKAGE_FILES);
	const url = files.includes("package.json") ? statedIn("package.json")?.url : undefined;
	return files.flatMap((file) => {
		const stated = statedIn(file);
		const directory = dirname(file) === "." ? undefined : dirname(file);
		if (stated !== undefined && stated.url === url && stated.directory === directory) return [];
		return [{ file, finding: `doesn't state its repository as ${JSON.stringify({ url: url ?? "the repository's address", directory })}` }];
	});
}

/** Each symbolic link a repository commits, each parent path that a group's config names, each script of a package.json that
 *  names a parent path or a path in another package, and each import by a parent path of a package's code from a group's or a service's feature. A group names a
 *  stepper, a base config, a waypoint base, a dependency and the code its features import by its package, and a script calls
 *  `haibun-cli`, which npm puts on the path, so the group runs the same wherever the repository is checked out. */
export function linksAndParentPaths(repository: string): TFound[] {
	const links = execFileSync("git", ["ls-files", "-s"], { cwd: repository, encoding: "utf-8", env: gitEnv() })
		.split("\n")
		.filter((line) => line.startsWith(`${LINK_MODE} `))
		.map((line) => ({ file: itemAt(line.split("\t"), 1), finding: "is a symbolic link, which a checkout elsewhere doesn't resolve" }));
	const configs = trackedFiles(repository, ":(glob)**/config*.json").flatMap((file) => {
		const parsed: unknown = JSON.parse(readFileSync(join(repository, file), "utf-8"));
		if (!ConfigSchema.safeParse(parsed).success) return [];
		return [...JSON.stringify(withoutTopSchema(parsed)).matchAll(PARENT_PATH)].map((m) => ({ file, finding: `names ${itemAt(m, 1)}, a parent path` }));
	});
	const scripts = trackedFiles(repository, "*package.json").flatMap((file) =>
		Object.entries(PackageScriptsSchema.parse(JSON.parse(readFileSync(join(repository, file), "utf-8"))).scripts ?? {}).flatMap(([name, script]) => [
			...(script.includes("../") ? [{ file, finding: `script ${name} names a parent path` }] : []),
			...script
				.split(/\s+/)
				.filter((word) => !word.startsWith("-") && existsSync(join(repository, dirname(file), word)))
				.filter((word) => packagesHolding(repository, relative(repository, join(repository, dirname(file), word))).some((dir) => dir !== dirname(file)))
				.map((word) => ({ file, finding: `script ${name} names ${word}, a path in another package` })),
		]),
	);
	const imports = trackedFiles(repository, "*.ts")
		.filter((file) => FEATURE_SOURCE.test(file) && !PACKAGE_CODE.test(file) && !TEST_MODULE.test(file))
		.flatMap((file) =>
			[...readFileSync(join(repository, file), "utf-8").matchAll(IMPORTED)]
				.map((m) => itemAt(m, 1))
				.filter((specifier) => specifier.startsWith("../") && PACKAGE_CODE.test(normalize(join(dirname(file), specifier))))
				.map((specifier) => ({ file, finding: `imports ${specifier}, a package's code, by a parent path` })),
		);
	return [...links, ...configs, ...scripts, ...imports, ...pathsOutOfRepository(repository)];
}

/** A tracked JSON file's value. */
const jsonOf = (repository: string, file: string): unknown => ts.jsonOf(file, readFileSync(join(repository, file), "utf-8"));

/** Whether a path from the repository root passes through a symbolic link, which names a place outside the repository. */
const throughLink = (repository: string, at: string): boolean =>
	at.split(sep).some((_, i, parts) => {
		const prefix = join(repository, ...parts.slice(0, i + 1));
		return existsSync(prefix) && lstatSync(prefix).isSymbolicLink();
	});

/** Returns `value` without a top-level `$schema` key, so relative `$schema` references aren't read as runtime paths. */
function withoutTopSchema(value: unknown): unknown {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
	return Object.fromEntries(Object.entries(value).filter(([key]) => key !== SCHEMA_KEY));
}

/** Each string of a JSON value, however deeply it nests. */
const stringsOf = (value: unknown): string[] => (typeof value === "string" ? [value] : typeof value === "object" && value !== null ? Object.values(value).flatMap(stringsOf) : []);

/** The directories from a path up to the repository root, apart from the root, that hold a package.json: each package that holds the path. */
const packagesHolding = (repository: string, at: string): string[] =>
	at
		.split(sep)
		.filter((part) => part !== "" && part !== ".")
		.map((_, i, parts) => parts.slice(0, i + 1).join(sep))
		.filter((dir) => existsSync(join(repository, dir, "package.json")));

/** Each relative path of a tracked file of code or JSON file, by its path from the repository root, that names a place the repository
 *  doesn't hold: outside its root, through a link, or in a package its .gitignore ignores, such as another repository's checkout or an
 *  installed package. A file of code names another package by the package's name, and a config names a base or a preset by its
 *  package's export, so each resolves as Node resolves it wherever the repository is checked out. */
function pathsOutOfRepository(repository: string): TFound[] {
	const named = [
		...CODE_FILES.flatMap((pattern) => trackedFiles(repository, pattern)).flatMap((file) =>
			[...readFileSync(join(repository, file), "utf-8").matchAll(IMPORT_SPECIFIER)].map((m) => ({ file, path: itemAt(m, 1), verb: "imports" })),
		),
		...trackedFiles(repository, JSON_FILE).flatMap((file) => stringsOf(withoutTopSchema(jsonOf(repository, file))).map((path) => ({ file, path, verb: "names" }))),
	]
		.filter(({ path }) => RELATIVE_PATH.test(path))
		.map((found) => ({ ...found, at: relative(repository, resolve(repository, dirname(found.file), found.path.replace(WILDCARD, ""))) }));
	const outside = named.filter(({ at }) => at.startsWith("..") || isAbsolute(at) || throughLink(repository, at));
	const holding = new Map(named.filter((found) => !outside.includes(found)).map(({ at }) => [at, packagesHolding(repository, at)]));
	const ignored = ignoredOf(repository, [...new Set([...holding.values()].flat())]);
	return named
		.filter((found) => outside.includes(found) || holding.get(found.at)?.some((dir) => ignored.has(dir)))
		.map(({ file, path, verb }) => ({ file, finding: `${verb} ${path}, which the repository doesn't hold: name it by its package` }));
}

/** The paths of `files` that a .gitignore entry of the repository ignores, whether or not git tracks them. */
function ignoredOf(repository: string, files: readonly string[]): Set<string> {
	const checked = spawnSync("git", ["check-ignore", "--no-index", "--stdin"], { cwd: repository, input: files.join("\n"), encoding: "utf-8", env: gitEnv() });
	if (checked.status !== 0 && checked.status !== 1) throw new Error(`git check-ignore failed in ${repository}: ${checked.stderr}. Check that git runs there.`);
	return new Set(checked.stdout.split("\n").filter(Boolean));
}

/** Lists the files of `pattern` in a repository by git's arguments `args`, each by its path from the repository root. */
const listed = (repository: string, args: readonly string[], pattern: string): string[] =>
	execFileSync("git", ["ls-files", ...args, "--", pattern], { cwd: repository, encoding: "utf-8", env: gitEnv() })
		.split("\n")
		.filter(Boolean);

/**
 * Each baseline a repository holds, tracked or not, ignored or not. An untracked listing reads every directory it reaches, and
 * an ignored directory such as node_modules holds hundreds of thousands of entries, so the listing doesn't enter one: the
 * untracked files outside ignored directories, and the ignored files outside them, named as ignored directories where git
 * stops. A baseline isn't kept inside an ignored directory, so the two listings hold every baseline.
 */
function baselineFiles(repository: string): string[] {
	const kept = listed(repository, ["--cached", "--others", "--exclude-standard"], BASELINE);
	const ignored = listed(repository, ["--others", "--ignored", "--exclude-standard", "--directory"], BASELINE).filter((file) => file.endsWith(BASELINE_SUFFIX));
	return [...new Set([...kept, ...ignored])];
}

/** Each group directory, by its path from the repository root, and every directory under it in the same package that holds a group's
 *  config, such as an instance a feature launches, each with its actualities file. A config that reads a .env file runs where the
 *  services that file names are, which commits its actualities file from there. */
function actualitiesFiles(repository: string, groupDirectories: readonly string[]): string[] {
	const nested = groupDirectories.flatMap((dir) =>
		trackedFiles(repository, `:(glob)${dir}/**/config*.json`)
			.filter((file) => packagesHolding(repository, dirname(file)).join() === packagesHolding(repository, dir).join())
			.filter((file) => {
				const config = ConfigSchema.safeParse(JSON.parse(readFileSync(join(repository, file), "utf-8")));
				return config.success && config.data.dotenv !== true;
			})
			.map(dirname),
	);
	return [...new Set([...groupDirectories, ...nested])].sort().map((dir) => join(dir, ACTUALITIES_FILE));
}

/**
 * Each long-term tracking file that a repository doesn't hold with its version: an actualities file of a group directory, since a
 * commit holds the durations and outcomes of the code it measures, and a baseline. A .gitignore entry doesn't ignore either, since a
 * later run would write a file git leaves out.
 */
export function untrackedRecords(repository: string, groupDirectories: readonly string[]): TFound[] {
	const tracked = new Set(trackedFiles(repository, "."));
	const records = actualitiesFiles(repository, groupDirectories);
	const baselines = baselineFiles(repository);
	const ignored = ignoredOf(repository, [...records, ...baselines]);
	return [...records, ...baselines].flatMap((file) => [
		...(tracked.has(file) ? [] : [{ file, finding: "isn't tracked: run its group, or its rule test, and commit the file with the code it measures" }]),
		...(ignored.has(file) ? [{ file, finding: "is ignored by a .gitignore entry: remove the entry, so a commit holds the file" }] : []),
	]);
}

/** Each test module, such as an authority that verifies any proof, that a config an instance is served from names among its steppers.
 *  `configs` are the git pathspecs of those configs and of each config they extend. Throws where a pathspec matches no config. */
export function servedTestModules(repository: string, configs: readonly string[]): TFound[] {
	return configs.flatMap((pathspec) => {
		const steppers = trackedFiles(repository, pathspec).flatMap((file) => {
			const config = ConfigSchema.safeParse(jsonOf(repository, file));
			return config.success ? [{ file, named: config.data.steppers }] : [];
		});
		if (steppers.length === 0) throw new Error(`${pathspec} matches no config that lists steppers. Correct the pathspec, or remove it.`);
		return steppers.flatMap(({ file, named }) =>
			named
				.filter((name) => typeof name === "string")
				.filter((name) => TEST_MODULE.test(`${name}.ts`))
				.map((name) => ({ file, finding: `loads ${name}, a test module, in an instance it serves` })),
		);
	});
}

/** Each actualities file of a group directory that git's attributes don't merge through the actualities merge driver. Each run of a
 *  group rewrites its entry, so two branches that ran the same group conflict line by line, and the driver merges them entry by entry. */
export function recordsMergedByLine(repository: string, groupDirectories: readonly string[]): TFound[] {
	const records = actualitiesFiles(repository, groupDirectories);
	const checked = spawnSync("git", ["check-attr", "--stdin", "merge"], { cwd: repository, input: records.join("\n"), encoding: "utf-8", env: gitEnv() });
	if (checked.status !== 0) throw new Error(`git check-attr failed in ${repository}: ${checked.stderr}. Check that git runs there.`);
	const stated = new Set(checked.stdout.split("\n"));
	return records
		.filter((file) => !stated.has(`${file}: merge: ${ACTUALITIES_MERGE_DRIVER}`))
		.map((file) => ({ file, finding: `isn't merged by its entries: add "${ACTUALITIES_FILE} merge=${ACTUALITIES_MERGE_DRIVER}" to the repository's .gitattributes` }));
}

/** Each relative link and each quoted path of the markdown documents, by their paths from the repository root, that names a path
 *  absent from the repository, and each module their code imports from a workspace package that the package doesn't export. A
 *  path resolves from its document or from the repository root, and a module through its package's export map. */
export function brokenPaths(repository: string, documents: readonly string[], packages: TPackages): TFound[] {
	return documents.flatMap((document) => {
		const text = readFileSync(join(repository, document), "utf-8");
		const named = [...text.matchAll(MARKDOWN_LINK)].map((m) => itemAt(m, 1)).filter((target) => !NOT_A_PATH.test(target));
		const quoted = [...text.matchAll(QUOTED_PATH)].map((m) => itemAt(m, 1)).filter((target) => !GENERATED.test(target));
		const absent = [...named, ...quoted]
			.map((target) => target.replace(/#.*/, ""))
			.filter((target) => target !== "")
			.filter((target) => !existsSync(resolve(repository, dirname(document), target)) && !existsSync(resolve(repository, target)))
			.map((target) => ({ file: document, finding: `names ${target}, which the repository doesn't hold` }));
		const unexported = [...text.matchAll(PACKAGE_IMPORT)]
			.map((m) => itemAt(m, 1))
			.filter((specifier) => namesWorkspacePackage(specifier, packages) && resolvedSource(repository, document, specifier, packages) === undefined)
			.map((specifier) => ({ file: document, finding: `imports ${specifier}, which its package doesn't export` }));
		return [...absent, ...unexported];
	});
}

const SUITE_FILE = "e2e.json";
const SUITE_CONFIGS_KEY = "configs";
const LOCAL_SCHEMA_DIR = "schemas/";
const STEP_GRAPH_BASELINE = /(?:^|\/)(?:core-)?step-graph\.baseline\.json$/;
const GOVERNANCE_SCHEMAS: readonly [string, string][] = [
	["scripts/required-actions.json", CORE_SCHEMAS.requiredActions],
	["scripts/grants.json", CORE_SCHEMAS.grants],
	["scripts/prose.allowed.json", CORE_SCHEMAS.proseAllowed],
];

/** Checks that every tracked haibun JSON file in `repository` states a `$schema` resolving to its generated JSON schema. */
export function jsonSchemaFindings(repository: string): TFound[] {
	const tracked = new Set(trackedFiles(repository, "."));
	const pairs: { file: string; expected: string; allowLocalSchema?: boolean }[] = [];
	for (const file of trackedFiles(repository, ":(glob)**/config*.json")) {
		if (ConfigSchema.safeParse(jsonOf(repository, file)).success) pairs.push({ file, expected: CORE_SCHEMAS.specl, allowLocalSchema: true });
	}
	for (const file of trackedFiles(repository, JSON_FILE)) {
		if (file === SUITE_FILE || (!file.endsWith(".schema.json") && hasArrayField(jsonOf(repository, file), SUITE_CONFIGS_KEY))) {
			pairs.push({ file, expected: CLI_SCHEMAS.suite });
		}
	}
	for (const file of new Set([...trackedFiles(repository, ACTUALITIES_FILE), ...trackedFiles(repository, `:(glob)**/${ACTUALITIES_FILE}`)])) {
		pairs.push({ file, expected: CLI_SCHEMAS.actualities });
	}
	for (const file of trackedFiles(repository, BASELINE)) {
		pairs.push({ file, expected: STEP_GRAPH_BASELINE.test(file) ? LOGIC_SCHEMAS.stepGraphBaseline : CORE_SCHEMAS.baseline });
	}
	for (const [file, expected] of GOVERNANCE_SCHEMAS) {
		if (tracked.has(file)) pairs.push({ file, expected });
	}
	return pairs.flatMap(({ file, expected, allowLocalSchema }): TFound[] => {
		const parsed = jsonOf(repository, file);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return [{ file, finding: `lacks ${SCHEMA_KEY} pointing to ${expected}` }];
		const schema = Reflect.get(parsed, SCHEMA_KEY);
		if (typeof schema !== "string" || schema === "") return [{ file, finding: `lacks ${SCHEMA_KEY} pointing to ${expected}` }];
		const resolved = resolve(repository, dirname(file), schema);
		if (!existsSync(resolved)) return [{ file, finding: `names ${SCHEMA_KEY} ${schema}, which doesn't exist on disk` }];
		const local = allowLocalSchema === true && schema.startsWith(LOCAL_SCHEMA_DIR);
		return local || basename(resolved) === expected ? [] : [{ file, finding: `names ${SCHEMA_KEY} ${schema} instead of ${expected}` }];
	});
}

function hasArrayField(value: unknown, field: string): boolean {
	return typeof value === "object" && value !== null && !Array.isArray(value) && Array.isArray(Reflect.get(value, field));
}
