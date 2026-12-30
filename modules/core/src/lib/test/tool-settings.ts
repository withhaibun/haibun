/**
 * The rule of a repository's tool settings: each setting that a config of TypeScript, Biome, oxlint or Vitest states has a reason in
 * the repository's list, so a setting added to get one run to pass is refused until its reason is stated. A setting a tool already
 * applies by default is removed and has no entry.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ts from "../adapters/typescript-source.js";
import { SCHEMA_KEY } from "../adapters/schema-href.js";
import type { TFound } from "./baseline.js";
import { trackedFiles } from "./group-rules.js";

export const UNSTATED_SETTING = "states a setting that the list of tool settings gives no reason for";
export const UNHELD_REASON = "gives a reason for a setting that none of its configs states";
/** The JSON configs of the tools, as git pathspecs: those of TypeScript, Biome and oxlint. */
const TOOL_CONFIGS = [":(glob)**/tsconfig*.json", ":(glob)**/biome*.json", ":(glob)**/.oxlintrc.json"];
/** What divides the keys of a setting's path. */
const KEY_SEPARATOR = ".";

/** The reason of each setting, by the setting's path, for the configs a pattern names. A reason of a path is the reason of each setting under it. */
export type TSettingReasons = Readonly<Record<string, Readonly<Record<string, string>>>>;
/** The value of each config the rule reads, by its path from the repository's root. */
export type TToolConfigs = Readonly<Record<string, unknown>>;

/** The name of an item of a list of named settings, such as a project of a Vitest config, which states it itself or in its `test`. */
function nameOf(item: unknown): string | undefined {
	if (typeof item !== "object" || item === null) return undefined;
	const { name, test } = item as { name?: unknown; test?: unknown };
	return typeof name === "string" ? name : nameOf(test);
}

/** The path of each setting a config states: the keys that lead to each value that isn't an object of further settings. An item of a list whose items each state a name is under its name. */
export function settingPaths(config: unknown, at: readonly string[] = []): string[] {
	if (Array.isArray(config) && config.length > 0 && config.every((item) => nameOf(item) !== undefined))
		return config.flatMap((item) => settingPaths(item, [...at, String(nameOf(item))]));
	const isSettings = typeof config === "object" && config !== null && !Array.isArray(config) && Object.keys(config).length > 0;
	if (!isSettings) return [at.join(KEY_SEPARATOR)];
	return Object.entries(config).flatMap(([key, value]) => (key === SCHEMA_KEY ? [] : settingPaths(value, [...at, key])));
}

/** A pattern with `*` for one name, each name ended by `separator`, as an expression that matches from the start. */
const patternOf = (pattern: string, separator: string): string =>
	`^${pattern
		.split("*")
		.map(RegExp.escape)
		.join(`[^${RegExp.escape(separator)}]*`)}`;
/** Whether `pattern` names the config at `file`: `*` is one name of its path. */
const names = (pattern: string, file: string): boolean => new RegExp(`${patternOf(pattern, "/")}$`).test(file);
/** Whether a reason of `stated` is the reason of the setting at `path`: the setting itself, or one it is under. `*` is one key. */
const covers = (stated: string, path: string): boolean => new RegExp(`${patternOf(stated, KEY_SEPARATOR)}(${RegExp.escape(KEY_SEPARATOR)}|$)`).test(path);

/** The JSON configs of the tools that the repository tracks, each parsed, by its path. */
export function trackedToolConfigs(repository: string): TToolConfigs {
	return Object.fromEntries(trackedFiles(repository, TOOL_CONFIGS).map((file) => [file, ts.jsonOf(file, readFileSync(join(repository, file), "utf-8"))]));
}

/** Each setting of `configs` that `reasons` gives no reason for, by its config, and each reason whose setting none of the configs its pattern names states, by its pattern. */
export function toolSettingFindings(configs: TToolConfigs, reasons: TSettingReasons): TFound[] {
	const settings = Object.entries(configs).map(([file, config]) => ({ file, paths: settingPaths(config) }));
	const listed = Object.entries(reasons).map(([pattern, stated]) => ({ pattern, stated: Object.keys(stated) }));
	const unstated = settings.flatMap(({ file, paths }) => {
		const stated = listed.filter(({ pattern }) => names(pattern, file)).flatMap((entry) => entry.stated);
		return paths.filter((path) => !stated.some((reason) => covers(reason, path))).map((path) => ({ file, finding: `${UNSTATED_SETTING}: ${path}` }));
	});
	const unheld = listed.flatMap(({ pattern, stated }) => {
		const paths = settings.filter(({ file }) => names(pattern, file)).flatMap((config) => config.paths);
		return stated.filter((reason) => !paths.some((path) => covers(reason, path))).map((reason) => ({ file: pattern, finding: `${UNHELD_REASON}: ${reason}` }));
	});
	return [...unstated, ...unheld];
}

/** The reason of each compiler option that every repository built on haibun states, as haibun's `modules/tsconfig.settings.json` states them. */
export const COMPILER_REASONS = {
	"compilerOptions.target": "the code that is written is the code that runs: the supported Node and each bundle's own target read its syntax",
	"compilerOptions.module": "an import is resolved as Node resolves it, by a package's exports and a file's extension",
	"compilerOptions.isolatedModules":
		"Vitest and esbuild compile a file by itself, so a construct that needs another file's types is an error at compile time, and not a fault at run time",
	"compilerOptions.types": "the globals of Node alone are in scope of every file, and a file imports each other package it reads",
	"compilerOptions.skipLibCheck":
		"the declarations of some dependencies (@hono/mcp, vscode-jsonrpc, @recogito/text-annotator) don't compile under this compiler, and `npm run compile` fails without it",
	"compilerOptions.noFallthroughCasesInSwitch": "a case that runs into the next is an error",
	"compilerOptions.noUncheckedIndexedAccess": "an item read by its index or key may be absent, so its reader handles the absence",
	"compilerOptions.sourceMap": "a stack trace of built code names the line of its source",
	"compilerOptions.declarationMap": "an editor opens the source of a declaration, and not its built declaration",
	"compilerOptions.composite": "`tsc -b` builds each project once, after the projects it references",
	"compilerOptions.noEmitOnError": "declarations are written only from a compile that passed, as the rule of declarations requires",
	"watchOptions.excludeDirectories": "a watch build doesn't start again for a file that a build or a run of a feature writes",
} as const;

/** The reason of each setting of `.oxlintrc.json`, which a repository built on haibun states as haibun does. */
export const OXLINT_REASONS = {
	plugins: "the rules of TypeScript are the ones this config states",
	categories: "oxlint checks the three type-aware rules below alone, and Biome checks the rest",
	options: "the rules below read types, and a directive that disables nothing is an error",
	ignorePatterns: "built code, captures, declarations and plain JavaScript aren't checked by rules that read types",
	rules: "a promise that isn't awaited, a condition its type settles, and a template that prints a value which isn't text each compile and are each a fault",
} as const;
