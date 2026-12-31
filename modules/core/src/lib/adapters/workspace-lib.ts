import path, { dirname } from "path";
import nodeFS from "fs";

import { namesPackage, type TStepperEntry } from "../actuality/domains/actuality.js";
import { AStepper, type CStepper } from "../steps/domains/stepper.js";
import type { TSourceName } from "../domains/source-link.js";
import { createSteppers } from "../domains/util.js";
import { use } from "./module-loader.js";
import { fileURLToPath } from "url";
import type { RemoteStepperProxy } from "../transport/remote-proxy-stepper.js";

function assertRemoteProxyClass(cls: unknown): asserts cls is typeof RemoteStepperProxy {
	if (typeof cls !== "function" || !(cls.prototype instanceof AStepper)) {
		throw new Error(`${REMOTE_PROXY} is not a stepper class`);
	}
}

/** The file-system calls feature collection and workspace discovery make, which a test gives in place of node's. */
export type TFileSystem = Pick<typeof nodeFS, "existsSync" | "readdirSync" | "statSync" | "readFileSync">;
/** The steppers the entries name, loaded and constructed, with any further stepper classes after them. */
export async function getCreateSteppers(steppers: TStepperEntry[], addSteppers: CStepper[]) {
	return createSteppers((await getSteppers(steppers)).concat(addSteppers));
}

export async function getSteppers(stepperEntries: TStepperEntry[]) {
	const steppers: CStepper[] = [];
	for (const entry of stepperEntries) {
		if (typeof entry === "string") {
			try {
				// A stepper is loaded once, however many entries name it: a run adds one with --with-steppers that its config may list.
				const S = await getStepper(entry);
				if (!steppers.includes(S)) steppers.push(S);
			} catch (e) {
				console.error(`couldn't load the stepper ${entry} from "${getModuleLocation(entry)}"`, e);
				throw e;
			}
		} else {
			// Remote stepper: create a factory that returns a pre-configured RemoteStepperProxy
			const { remote } = entry;
			const RemoteProxy: unknown = await use(REMOTE_PROXY);
			assertRemoteProxyClass(RemoteProxy);
			steppers.push(
				class extends RemoteProxy {
					constructor() {
						super(remote);
					}
				},
			);
		}
	}
	return steppers;
}
export const workspaceRoot = getWorkspaceRoot();

type TImportMeta = { url: string };

export function getPackageLocation(meta: TImportMeta) {
	return dirname(fileURLToPath(meta.url));
}

function getWorkspaceRoot() {
	let currentDir = path.resolve(process.cwd());

	while (true) {
		const packageJsonPath = path.resolve(currentDir, "package.json");
		if (nodeFS.existsSync(packageJsonPath)) {
			const pkg = JSON.parse(nodeFS.readFileSync(packageJsonPath, "utf-8"));
			if (pkg.name === "haibun" || pkg.workspaces) return currentDir;
		}
		const parentDir = dirname(currentDir);
		if (parentDir === currentDir) break;
		currentDir = parentDir;
	}

	return process.cwd();
}

const pkgJsonCache = new Map<string, TPackageJson>();

/** Resolved at module init to avoid repeated fileURLToPath + path.resolve on every stepper load.
 *  Uses getPackageLocation so the path is correct whether core is a linked/installed dependency
 *  (build/steps) or the current workspace in src mode (src/steps). */
const CORE_STEPS_DIR = path.resolve(getPackageLocation(import.meta), "../../steps");
/** Where core's remote stepper proxy is, which the stepper of a remote entry extends. The loader reads it as it reads every stepper. */
const REMOTE_PROXY = path.join(CORE_STEPS_DIR, "../lib/transport/remote-proxy-stepper");

/** An export's target: a path, or a map of conditions, each to a target, which may itself be a map of conditions. */
type TExportTarget = string | { [condition: string]: TExportTarget };
/** The repository a package's sources are in, as npm's `repository` field states it: its URL, and the package's directory from its top where the package isn't at the top. */
type TStatedRepository = { url?: string; directory?: string };
type TPackageJson = { name?: string; exports?: Record<string, TExportTarget>; repository?: TStatedRepository };
/** A package that names itself: its name, its directory, and the repository it states. */
type TNamedPackage = { name: string; dir: string; repository?: TStatedRepository };

function packageJsonAt(dir: string, fs: Pick<TFileSystem, "existsSync" | "readFileSync">): TPackageJson | undefined {
	const at = path.join(dir, "package.json");
	if (!fs.existsSync(at)) return undefined;
	const cached = pkgJsonCache.get(at);
	if (cached) return cached;
	const read: TPackageJson = JSON.parse(String(fs.readFileSync(at, "utf-8")));
	pkgJsonCache.set(at, read);
	return read;
}

/** Whether this process may read `at`: Node's permission model is off, or it grants the read. Node defines `process.permission` only where the model is on. */
export const mayRead = (at: string): boolean => !("permission" in process) || process.permission.has("fs.read", at);

/** Returns the nearest package that names itself at or above the directory of the file `at`, or undefined where none does below the first directory this process may not read. */
function packageAt(at: string, fs: Pick<TFileSystem, "existsSync" | "readFileSync">): TNamedPackage | undefined {
	for (let dir = path.dirname(path.resolve(at)); mayRead(path.join(dir, "package.json")); dir = path.dirname(dir)) {
		const { name, repository } = packageJsonAt(dir, fs) ?? {};
		if (name !== undefined) return { name, dir, repository };
		if (path.dirname(dir) === dir) return undefined;
	}
	return undefined;
}

/** Returns the name of the nearest package at or above the directory of the file `at`, read from this process's file system. */
export const packageNameOf = (at: string): string | undefined => packageAt(at, nodeFS)?.name;

/** Returns what names the file `at` as a source: its nearest package, and its path from the top of the repository that the package states, which is the same in a checkout, in an
 *  image and where the package is installed. Returns undefined where no package that states its repository holds the file. */
export function sourceNameOf(at: string): TSourceName | undefined {
	const held = packageAt(at, nodeFS);
	return held?.repository === undefined ? undefined : { package: held.name, path: path.join(held.repository.directory ?? "", path.relative(held.dir, path.resolve(at))) };
}

/** Returns the top of the repository that the package holding `dir` states, or undefined where no package states one or the package isn't at its directory there, as an installed one isn't. */
export function statedTopOf(dir: string): string | undefined {
	const held = packageAt(path.join(dir, "package.json"), nodeFS);
	if (held?.repository === undefined) return undefined;
	const { directory = "" } = held.repository;
	const top = path.join(held.dir, path.relative(directory, "."));
	return path.join(top, directory) === held.dir ? top : undefined;
}

/** The codes Node states where a package isn't installed and where its exports don't cover a subpath, which `packageLocation` states alike. */
export const UNRESOLVED_PACKAGE = { notFound: "ERR_MODULE_NOT_FOUND", notExported: "ERR_PACKAGE_PATH_NOT_EXPORTED" } as const;
const unresolved = (message: string, code: (typeof UNRESOLVED_PACKAGE)[keyof typeof UNRESOLVED_PACKAGE]) => Object.assign(new Error(message), { code });

/** Whether `err` states that a package isn't installed or doesn't export a subpath. */
export const isUnresolvedPackage = (err: unknown): boolean => err instanceof Error && Object.values<unknown>(UNRESOLVED_PACKAGE).includes(Reflect.get(err, "code"));

/** The refusal of a package that no directory at or above `from` holds, which names the package and where the search began. */
export const packageNotInstalledRefusal = (pkgName: string, from: string): string =>
	`the package ${pkgName} isn't installed at or above ${from}, and isn't a package there; install it in the workspace`;

/** Returns the directory of the package `pkgName`, as Node finds it from `from`: the nearest directory at or above `from` that is that
 *  package, since a package names itself from inside it, or that holds it in its node_modules. Throws where a directory at or above
 *  `from` doesn't hold it, with the code `UNRESOLVED_PACKAGE.notFound`. */
function packageDir(pkgName: string, from: string, fs: Pick<TFileSystem, "existsSync" | "readFileSync">): string {
	for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
		if (packageJsonAt(dir, fs)?.name === pkgName) return dir;
		const installed = path.join(dir, "node_modules", pkgName);
		if (packageJsonAt(installed, fs) !== undefined) return installed;
		if (path.dirname(dir) === dir) throw unresolved(packageNotInstalledRefusal(pkgName, from), UNRESOLVED_PACKAGE.notFound);
	}
}

/** The refusal of an exports condition map that names no target for a subpath, which names the package and the subpath. */
export const conditionMapWithoutTargetRefusal = (pkgName: string, subpath: string): string => `package ${pkgName} exports a condition map without a target for subpath ${subpath}`;

/** Returns where a package exports `subpath`, as Node maps it: the exact export, else the pattern with the longest prefix, each at its
 *  `default` branch, which the compiled output takes where the `haibun-source` condition is inactive. A package without an exports map
 *  exports every path in its directory. Throws where the exports map doesn't cover the subpath, with the code `UNRESOLVED_PACKAGE.notExported`. */
function exportedPath(pkgDir: string, pkgName: string, subpath: string, exports: Record<string, TExportTarget> | undefined): string {
	if (exports === undefined) return path.join(pkgDir, subpath);
	const target = (t: TExportTarget): string => {
		if (typeof t === "string") return t;
		const chosen = t.default ?? t.node ?? t.require ?? t.import ?? Object.values(t)[0];
		if (chosen === undefined) throw new Error(conditionMapWithoutTargetRefusal(pkgName, subpath));
		return target(chosen);
	};
	const exact = exports[subpath] || exports[`${subpath}.js`];
	if (exact) return path.join(pkgDir, target(exact));
	const patterns = Object.entries(exports)
		.filter(([pattern]) => pattern.endsWith("/*") && subpath.startsWith(pattern.slice(0, -1)))
		.sort(([a], [b]) => b.length - a.length);
	const [matched] = patterns;
	if (matched === undefined) throw unresolved(`package ${pkgName} exports map does not cover subpath ${subpath}`, UNRESOLVED_PACKAGE.notExported);
	const [pattern, patternTarget] = matched;
	return path.join(pkgDir, target(patternTarget).replace("*", subpath.slice(pattern.length - 1)));
}

/** The refusal of a package's export whose name has a segment that leads out of the package's directory. */
export const packageSegmentRefusal = (name: string): string =>
	`${name} isn't a package's export: a segment of the name is "." or "..". Name the export by its path within the package`;

/** Returns the file or directory a package export names, such as `@haibun/cli/config.base.json`, as Node finds the package from `from`.
 *  Throws where a segment of the name is `.` or `..`, as Node refuses one, so an export stays inside its package's directory. */
export function packageLocation(name: string, from: string, fs: Pick<TFileSystem, "existsSync" | "readFileSync">): string {
	const parts = name.split("/");
	if (parts.some((part) => part === "." || part === "..")) throw new Error(packageSegmentRefusal(name));
	const pkgName = `${parts[0]}/${parts[1]}`;
	const pkgDir = packageDir(pkgName, from, fs);
	if (parts.length === 2) return pkgDir;
	return exportedPath(pkgDir, pkgName, `./${parts.slice(2).join("/")}`, packageJsonAt(pkgDir, fs)?.exports);
}

/** A core stepper's name, as a config writes one: a word of letters, digits and hyphens, without a path. */
const CORE_STEPPER_NAME = /^[A-Za-z][A-Za-z0-9-]*$/;

/** Returns why `name` doesn't name a stepper a run loads, or undefined where it does: a package's export, a path within the workspace,
 *  from the working directory or absolute, or a core stepper's name. A URL and a path outside the workspace are refused before they
 *  are imported (review C17). */
export function stepperNameRefusal(name: string, cwd: string, root: string): string | undefined {
	if (name.startsWith(".") || path.isAbsolute(name)) {
		const within = path.relative(root, path.resolve(cwd, name));
		return within.startsWith("..") || path.isAbsolute(within) ? `the stepper ${name} is outside the workspace ${root}; name a stepper within it, or a package's export` : undefined;
	}
	if (namesPackage(name) || CORE_STEPPER_NAME.test(name)) return undefined;
	return `${name} isn't a valid stepper name. Use a package's export such as @haibun/web-playwright, a path from the config's directory such as ./gold-stepper.ts, or a core stepper's name such as variables-stepper`;
}

/** Returns the file of the stepper `name` names, and throws where `stepperNameRefusal` refuses it. */
export function getModuleLocation(name: string) {
	const refusal = stepperNameRefusal(name, process.cwd(), workspaceRoot);
	if (refusal !== undefined) throw new Error(refusal);
	if (name.startsWith(".") || path.isAbsolute(name)) return path.resolve(process.cwd(), name);
	if (namesPackage(name)) return packageLocation(name, process.cwd(), nodeFS);
	return path.join(CORE_STEPS_DIR, name);
}

async function getStepper(s: string) {
	try {
		const loc = getModuleLocation(s);
		const S: CStepper = await use(loc);
		return S;
	} catch (e) {
		console.error(`couldn't load the stepper ${s}`);
		throw e;
	}
}
