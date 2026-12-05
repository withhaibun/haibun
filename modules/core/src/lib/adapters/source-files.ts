/**
 * Reads where a stepper declares a step: the package that holds the declaring file, the file's path from the top of its git
 * repository, and the line of the step's key. A stepper's steps state the module that declared them (`stepsDeclaredIn` in `stepper.ts`), which is a
 * built file where the stepper runs from its build, so the adapter reads the file of the module's sources that the build compiled.
 */
import nodeFS from "node:fs";
import path from "node:path";
import { SourceMap } from "node:module";
import { fileURLToPath } from "node:url";
import { moduleDirsOf, moduleRootOf } from "./dependency-state.js";
import type { TDeclaredLine, TDeclaredSource } from "../domains/source-link.js";
import type { TCallSite } from "../domains/declared-at.js";
import { packageNameOf } from "./workspace-lib.js";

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

/** Returns the top of the git checkout that holds a directory. */
function checkoutTopOf(dir: string): string {
	for (let at = dir; ; at = path.dirname(at)) {
		if (nodeFS.existsSync(path.join(at, GIT_DIR))) return at;
		if (path.dirname(at) === at) throw new Error(`${dir} isn't inside a git checkout, so a step's path from its repository's top can't be stated.`);
	}
}

/** The lines of each file the adapter read, by the file. A file's text doesn't change while actuality runs. */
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
			`${file} doesn't hold the key ${stepName} in the declareSteps of a class of ${classNames.join(", ")}. Declare each step by its key in the class's declareSteps.`,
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
	if (pkg === undefined) throw new Error(`${file} isn't inside a named package, so its source link can't name one. Name the package in its package.json.`);
	return declaredIn(file, lineNumber, pkg);
}

/** Returns the declaration a line of a source file states, its path resolved from the working directory as a feature's base states
 *  it, or undefined where a package doesn't hold the file, as for a feature that a caller sends as text. */
export function lineLocation({ path: at, lineNumber }: TDeclaredLine): TDeclaredSource | undefined {
	const file = path.resolve(at);
	const pkg = packageNameOf(file);
	return pkg === undefined ? undefined : declaredIn(file, lineNumber, pkg);
}

/** Returns where a stepper of the classes `classNames`, its own first, declares the step `stepName`, in the module that declared its steps. */
export function stepLocation(module: string, classNames: readonly string[], stepName: string): TDeclaredSource {
	const file = sourceFileOf(module);
	return declaredSource(file, stepLineIn(file, classNames, stepName));
}

/** Returns the source line of a call: its own line where its module is a source, or the line its module's source map names where the
 *  module is built, read from the map tsc writes beside the built file. */
export function callLocation({ module, line, column }: TCallSite): TDeclaredSource {
	const built = nodeFS.realpathSync(pathOf(module));
	const map = `${built}.map`;
	if (!built.endsWith(".js") || !nodeFS.existsSync(map)) return declaredSource(sourceFileOf(module), line);
	const entry = new SourceMap(JSON.parse(nodeFS.readFileSync(map, UTF8))).findEntry(line - 1, column - 1);
	if (!("originalSource" in entry)) throw new Error(`${map} doesn't map line ${line} of ${built} to a source. Build the package again.`);
	return declaredSource(path.resolve(path.dirname(built), pathOf(entry.originalSource)), entry.originalLine + 1);
}
