/**
 * Reads where a stepper declares a step: the package that holds the declaring file, the file's path from the top of its git
 * repository, and the line of the step's key. A stepper's steps state the call site that declared them (`stepsSource` in `stepper.ts`), which is a
 * built file where the stepper runs from its build, so the adapter reads the file of the module's sources that the build compiled.
 */
import nodeFS from "node:fs";
import path from "node:path";
import { SourceMap } from "node:module";
import { fileURLToPath } from "node:url";
import { listedFiles, trackedFiles, untrackedFiles } from "./listed-files.js";
import { isFeaturePath } from "../domains/features.js";
import { moduleDirsOf, moduleRootOf } from "./dependency-state.js";
import { readableSegments, sourcePathOf, type TDeclaredLine, type TDeclaredSource, type TSourceName } from "../domains/source-link.js";
import { ORIGIN_IN, type TCallSite, type TModuleOrigin, type TResolveOrigin } from "../domains/declared-at.js";
import { packageLocation, packageNameOf } from "./workspace-lib.js";

/** The directory or file git holds a repository's data in; a linked worktree holds a file of that name. */
const GIT_DIR = ".git";
const UTF8 = "utf-8";

/** The scheme of a module named by its URL, as a stack and a source map name a module. */
const FILE_SCHEME = "file:";
/** Returns the path a module's location names, as a file URL or a path. */
const pathOf = (location: string): string => (location.startsWith(FILE_SCHEME) ? fileURLToPath(location) : location);

/** Returns the file of the sources that a built module compiled from, or the module's own file where the module is a source. */
function sourceFileOf(module: string): string {
	const file = nodeFS.realpathSync(pathOf(module));
	const root = moduleRootOf(file);
	if (root === undefined) throw new Error(`${file} isn't inside a package, so its source can't be located. Declare its steps in a package's module.`);
	const { rootDir, outDir } = moduleDirsOf(root);
	if (outDir === undefined || !file.startsWith(`${outDir}${path.sep}`)) return file;
	const source = path.join(rootDir, path.relative(outDir, file)).replace(/\.js$/, ".ts");
	if (!nodeFS.existsSync(source)) throw new Error(`${file} is built from ${source}, which doesn't exist. Build the package again.`);
	return source;
}

/** Returns the top of the git checkout that holds `dir`, the nearest directory above it that holds `.git`, or undefined outside a checkout. */
export function checkoutOf(dir: string): string | undefined {
	for (let at = dir; ; at = path.dirname(at)) {
		if (nodeFS.existsSync(path.join(at, GIT_DIR))) return at;
		if (path.dirname(at) === at) return undefined;
	}
}

/** Where a file is held: the top of the git checkout that holds it, and its path from that top. */
type TRepositoryLocation = { readonly top: string; readonly path: string };

/** Returns the path `file` reaches through each symbolic link of its directories, and through its own where it exists, so a file has the same path before
 *  it is written as after. */
function reachedPathOf(file: string): string {
	if (nodeFS.existsSync(file)) return nodeFS.realpathSync(file);
	const dir = path.dirname(file);
	return dir === file ? file : path.join(reachedPathOf(dir), path.basename(file));
}

/** Returns the top of the git checkout that holds `file`, by the path the file reaches, with the file's path from that top, or
 *  undefined outside a checkout. */
function repositoryLocationOf(file: string): TRepositoryLocation | undefined {
	const real = reachedPathOf(file);
	const top = checkoutOf(path.dirname(real));
	return top === undefined ? undefined : { top, path: path.relative(top, real) };
}

/** Returns the top of the git checkout that holds a directory. */
function checkoutTopOf(dir: string): string {
	const top = checkoutOf(dir);
	if (top === undefined) throw new Error(`${dir} isn't inside a git checkout, so a step's path from its repository's top can't be determined.`);
	return top;
}

/** The lines of each module the adapter searched for a declaration, by its file. A loaded module keeps the lines it was loaded with. */
const linesByFile = new Map<string, readonly string[]>();
const linesOf = (file: string): readonly string[] => {
	const held = linesByFile.get(file);
	if (held !== undefined) return held;
	const lines = nodeFS.readFileSync(file, UTF8).split("\n");
	linesByFile.set(file, lines);
	return lines;
};

/** A property's key as a line states it: a name, a quoted name, or a constant in brackets. */
const PROPERTY_KEY = /^\s*(?:["']?(\w+)["']?|\[(\w+)\])\s*[:(]/;

/** Returns the key a line states for a property: its name, or the text of the constant its brackets name, which `file` or the module
 *  it imports the constant from declares. Returns undefined where the line doesn't state a key, or its constant's text isn't found. */
function keyOf(file: string, line: string): string | undefined {
	const matched = PROPERTY_KEY.exec(line);
	if (matched === null) return undefined;
	const [, named, constant] = matched;
	return named !== undefined ? named : constant === undefined ? undefined : constantText(file, constant);
}

/** Returns the text of the string constant `name`, as `file` declares it or the module `file` imports it from by a relative path does. */
function constantText(file: string, name: string): string | undefined {
	const text = linesOf(file).join("\n");
	const declared = new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`).exec(text)?.[1];
	if (declared !== undefined) return declared;
	const from = new RegExp(`import\\s*(?:type\\s*)?\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*["'](\\.[^"']+)["']`).exec(text)?.[1];
	return from === undefined ? undefined : constantText(path.resolve(path.dirname(file), from).replace(/\.js$/, ".ts"), name);
}

/** Returns the line, counted from 1, of the key of a step that the first of `classNames` that `file` declares states through
 *  `declareSteps`. A stepper's classes are its own and each it extends, so a step it inherits is found in its parent's module. */
function stepLineIn(file: string, classNames: readonly string[], stepName: string): number {
	const lines = linesOf(file);
	/** The index of the first line after `from` that `matches`, or undefined where `from` is undefined or a later line doesn't. */
	const after = (from: number | undefined, matches: (line: string) => boolean): number | undefined => {
		const at = from === undefined ? -1 : lines.findIndex((line, index) => index > from && matches(line));
		return at < 0 ? undefined : at;
	};
	const classAt = classNames.map((className) => after(-1, (line) => new RegExp(`\\bclass ${className}\\b`).test(line))).find((at) => at !== undefined);
	const keyAt = after(
		after(classAt, (line) => line.includes("declareSteps(")),
		(line) => keyOf(file, line) === stepName,
	);
	if (keyAt === undefined)
		throw new Error(
			`${file} has no step with the key ${stepName} in the declareSteps of any of the classes ${classNames.join(", ")}. Declare each step by its key in the class's declareSteps.`,
		);
	return keyAt + 1;
}

/** Returns a declaration at `lineNumber` of the source `file` that the package `pkg` holds, with the file's path from its repository's top. */
const declaredIn = (file: string, lineNumber: number, pkg: string): TDeclaredSource => ({
	path: file,
	lineNumber,
	package: pkg,
	fromRepository: path.relative(checkoutTopOf(path.dirname(file)), file),
});

/** Returns a declaration at `lineNumber` of the source `file`, with the package that holds the file and its path from its repository's top. */
function declaredSource(file: string, lineNumber: number): TDeclaredSource {
	const pkg = packageNameOf(file);
	if (pkg === undefined)
		throw new Error(`${file} isn't inside a package that has a name, so its source link can't include a package name. Add a name to the package's package.json.`);
	return declaredIn(file, lineNumber, pkg);
}

/** Returns the declaration a line of a source file states, its path resolved from the working directory as a feature's base states
 *  it, or undefined where no package in a git checkout holds the file, as for a feature that a caller sends as text. */
export function lineLocation({ path: at, lineNumber }: TDeclaredLine): TDeclaredSource | undefined {
	const file = path.resolve(at);
	const pkg = packageNameOf(file);
	return pkg === undefined || checkoutOf(path.dirname(file)) === undefined ? undefined : declaredIn(file, lineNumber, pkg);
}

/** The source path of each file the adapter named, by the file. A file's package and its place in its repository don't change while actuality runs. */
const sourcePathsByFile = new Map<string, string>();

/** Returns the source path of the file at `at`, a path from the working directory, as a record states it (`sourcePathOf`), or undefined where
 *  no package in a git checkout holds the file. A symbolic link is named by the file it reaches. */
export function sourcePathOfFile(at: string): string | undefined {
	const file = path.resolve(at);
	const held = sourcePathsByFile.get(file);
	if (held !== undefined) return held;
	const location = repositoryLocationOf(file);
	const pkg = location === undefined ? undefined : packageNameOf(path.join(location.top, location.path));
	if (location === undefined || pkg === undefined) return undefined;
	const named = sourcePathOf({ package: pkg, path: location.path });
	sourcePathsByFile.set(file, named);
	return named;
}

// C-DECISION: a file that no package holds, such as a config of a checkout without a package.json, is named by its path from the top of its
// checkout, which each process that runs it states alike, and one outside a checkout by its path from the working directory.
/** Returns what names the file at `at` where no package holds it: its path from the top of the checkout that holds it, or from the working
 *  directory outside a checkout, with each segment encoded as a source path's is. */
export function unpackagedPathOf(at: string): string {
	const location = repositoryLocationOf(path.resolve(at));
	return readableSegments(location === undefined ? path.relative(process.cwd(), path.resolve(at)) : location.path);
}

/** Returns the file `source` names in one of `checkouts`, or undefined where none of them holds it. */
export function fileOfSource(source: TSourceName, checkouts: ReadonlySet<string>): string | undefined {
	const named = sourcePathOf(source);
	return [...checkouts].map((top) => path.join(top, source.path)).find((file) => nodeFS.existsSync(file) && sourcePathOfFile(file) === named);
}

/** The files a line or a record names as a source: a feature or a module, and a document. A config isn't one, since its options can hold secrets. */
const SOURCE_FILE = /\.(?:feature|ts|md|n3)$/;

/** Returns the tops of the git checkouts an instance's sources are in: the working directory's, and each that holds one of `modules`. */
export const checkoutsOf = (modules: readonly string[]): ReadonlySet<string> =>
	new Set([checkoutOf(nodeFS.realpathSync(process.cwd())), ...modules.map((module) => repositoryLocationOf(pathOf(module))?.top)].filter((top) => top !== undefined));

/** The files git lists in each checkout the adapter read, by the checkout's top. What git ignores isn't among them. */
const listedByTop = new Map<string, Set<string>>();
/** Returns whether git lists the file at `at` from the top of the checkout `top`. Git is asked again for a file that isn't in the held list,
 *  so a file made since the list was read is found. */
function isListedIn(top: string, at: string): boolean {
	const held = listedByTop.get(top) ?? new Set(listedFiles(top, [""]));
	listedByTop.set(top, held);
	if (!held.has(at) && listedFiles(top, [at]).includes(at)) held.add(at);
	return held.has(at);
}

/** Returns whether this process may start git: Node's permission model is off, or it grants child processes. Node defines
 *  `process.permission` only where the model is on, so the property is looked for first. */
const mayStartGit = (): boolean => !("permission" in process) || process.permission.has("child");

// C-DECISION: a process that isn't granted child processes can't read what git ignores, so it serves only the sources its loaded steppers and
// domains declare, in place of a grant for every process that states its lines.
/** Returns whether an instance whose sources are in `checkouts` may serve `file`: a file of a source's kind that git lists in one of them. A
 *  symbolic link is judged by the file it reaches. No file is one where this process may not start git. */
export function isServableSource(file: string, checkouts: ReadonlySet<string>): boolean {
	const held = mayStartGit() && nodeFS.existsSync(file) ? repositoryLocationOf(file) : undefined;
	return held !== undefined && checkouts.has(held.top) && SOURCE_FILE.test(held.path) && isListedIn(held.top, held.path);
}

/** Returns whether git tracks `file` or lists it as new in the checkout that holds it. What git ignores, such as a file of credentials, isn't
 *  listed, and neither is a file outside a checkout. A symbolic link is judged by the file it reaches. Git is asked at each call, so a file
 *  made since the instance started is listed. */
export function isListedByGit(file: string): boolean {
	const held = nodeFS.existsSync(file) ? repositoryLocationOf(file) : undefined;
	return held !== undefined && listedFiles(held.top, [held.path]).includes(held.path);
}

/** The directory a package manager installs packages in. */
const INSTALLED_DIR = "node_modules";
const inInstalledDir = (file: string): boolean => file.split(path.sep).includes(INSTALLED_DIR);

/** Returns whether `place` is in a package a package manager installed, and not in a workspace's own package that a link in `node_modules` reaches. */
export const isInstalledPlace = (place: string): boolean => nodeFS.existsSync(place) && inInstalledDir(nodeFS.realpathSync(place));

/** Returns the first path that keeps `place` from being one whose every file a run starts from is tracked by git, or undefined where git
 *  tracks them all: a file itself, or, of a directory, one that holds no tracked file, and any feature in it that git doesn't track, one it
 *  ignores among them. A place that doesn't exist, or that is outside a checkout, is returned. A symbolic link is judged by what it reaches. */
export function untrackedAt(place: string): string | undefined {
	if (!nodeFS.existsSync(place)) return place;
	const real = nodeFS.realpathSync(place);
	const isDirectory = nodeFS.statSync(real).isDirectory();
	const top = checkoutOf(isDirectory ? real : path.dirname(real));
	if (top === undefined) return place;
	const from = path.relative(top, real);
	const tracked = trackedFiles(top, from);
	if (!isDirectory) return tracked.includes(from) ? undefined : place;
	if (tracked.length === 0) return place;
	const feature = untrackedFiles(top, from).find((file) => isFeaturePath(file) && !inInstalledDir(file));
	return feature === undefined ? undefined : path.join(top, feature);
}

/** Returns the text of a source file: of a module the adapter searched for a declaration, the text its declarations' lines are from, and of
 *  any other, such as a feature or a document, its text now. */
export const sourceText = (file: string): string => linesByFile.get(file)?.join("\n") ?? nodeFS.readFileSync(file, UTF8);

/** Returns where a stepper of the classes `classNames`, its own first, declares the step `stepName`, in the module that declared its steps. */
export function stepLocation(module: string, classNames: readonly string[], stepName: string): TDeclaredSource {
	const file = sourceFileOf(module);
	return declaredSource(file, stepLineIn(file, classNames, stepName));
}

/** The source map of each built file the adapter read, by the map's path. A built file doesn't change while actuality runs. */
const mapsByFile = new Map<string, SourceMap>();
const sourceMapOf = (map: string): SourceMap => {
	const held = mapsByFile.get(map);
	if (held !== undefined) return held;
	const read = new SourceMap(JSON.parse(nodeFS.readFileSync(map, UTF8)));
	mapsByFile.set(map, read);
	return read;
};

/** A source file, and the line and column of a call in it, counted from 1. */
type TSourcePosition = { file: string; line: number; column: number };

/** Returns the source position of a call: its own where its module is a source, or the one its module's source map names where the
 *  module is built, read from the map tsc writes beside the built file. */
function callPosition({ module, line, column }: TCallSite): TSourcePosition {
	const built = nodeFS.realpathSync(pathOf(module));
	const map = `${built}.map`;
	if (!built.endsWith(".js") || !nodeFS.existsSync(map)) return { file: sourceFileOf(module), line, column };
	const entry = sourceMapOf(map).findEntry(line - 1, column - 1);
	if (!("originalSource" in entry)) throw new Error(`${map} doesn't map line ${line} of ${built} to a source. Build the package again.`);
	return { file: path.resolve(path.dirname(built), pathOf(entry.originalSource)), line: entry.originalLine + 1, column: entry.originalColumn + 1 };
}

/** Returns the source line of a call, with its package and its path from its repository's top. */
export function callLocation(site: TCallSite): TDeclaredSource {
	const { file, line } = callPosition(site);
	return declaredSource(file, line);
}

/** The separator of a package's name and a path within it. */
const SEP = "/";
/** The prefix of a scoped package's name, whose name holds two segments. */
const SCOPE = "@";

/** Resolves a call site to its module's source as its package names it, such as `@haibun/core/lib/domains/resources.ts`: the package's
 *  name and the source's path from the package's source root, with the source's line and column. */
export const resolveOrigin: TResolveOrigin = (site) => {
	const key = `${site.module}:${site.line}:${site.column}`;
	const held = originsBySite.get(key);
	if (held !== undefined) return held;
	const { file, line, column } = callPosition(site);
	const sourcePath = sourcePathOfFile(file);
	const origin: TModuleOrigin = { in: ORIGIN_IN.module, module: packagedModuleOf(file), line, column, ...(sourcePath === undefined ? {} : { sourcePath }) };
	originsBySite.set(key, origin);
	return origin;
};
/** The origin of each call site the adapter resolved, by the site. A module's sources don't change while actuality runs, and a
 *  domain's registration resolves its call site each time actuality registers domains. */
const originsBySite = new Map<string, TModuleOrigin>();

/** The module each source file is, as its package names it, by the file. */
const modulesByFile = new Map<string, string>();
function packagedModuleOf(file: string): string {
	const held = modulesByFile.get(file);
	if (held !== undefined) return held;
	const root = moduleRootOf(file);
	const pkg = packageNameOf(file);
	if (root === undefined || pkg === undefined)
		throw new Error(`${file} isn't inside a package that has a name, so its origin can't include a package name. Add a name to the package's package.json.`);
	const module = [pkg, ...path.relative(moduleDirsOf(root).rootDir, file).split(path.sep)].join(SEP);
	modulesByFile.set(file, module);
	return module;
}

/** Returns the source a module origin names, finding its package from the working directory. */
export function originLocation({ module, line }: TModuleOrigin): TDeclaredSource {
	const parts = module.split(SEP);
	const named = module.startsWith(SCOPE) ? 2 : 1;
	const pkgDir = nodeFS.realpathSync(packageLocation(parts.slice(0, named).join(SEP), process.cwd(), nodeFS));
	return declaredSource(path.join(moduleDirsOf(pkgDir).rootDir, ...parts.slice(named)), line);
}
