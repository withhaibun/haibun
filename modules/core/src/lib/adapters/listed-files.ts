/**
 * The files of a repository as git lists them: those it tracks that the working tree holds, and those it doesn't ignore. A check, a
 * rule and the group runner each read a repository through this one listing, so what git ignores is never read.
 */
import { shellEnvironment } from "../actuality/domains/held-module-options.js";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { GIT_DIR } from "../domains/protocol.js";
import { checkoutNeeded } from "../domains/refusal-terms.js";
import { errorDetail } from "../domains/util.js";
import { refusalError } from "../transport/domains/rpc-wire.js";
import { mayRead } from "./workspace-lib.js";

/** A path from the root, as git reads one: the root itself is `.`. */
const ROOT = ".";

// C-DECISION: what git holds is found by the nearest `.git` and not by the repository a package states, so a file of a checkout nested in a package's directory is judged by its own checkout. The
// walk ends at the first directory this process may not read, since a checkout whose top it may not read isn't one it may serve a file of.
/** Returns the top of the git checkout that holds `dir`, the nearest directory at or above it that holds `.git`, or undefined outside a checkout. */
export function checkoutOf(dir: string): string | undefined {
	for (let at = dir; mayRead(join(at, GIT_DIR)); at = dirname(at)) {
		if (existsSync(join(at, GIT_DIR))) return at;
		if (dirname(at) === at) return undefined;
	}
	return undefined;
}

/** What a git command that this process runs is configured with, whatever the repository it reads states. Git runs no file monitor as it lists files, and a directory that holds a
 *  repository's own files under no `.git` isn't a repository, since a step may write such a directory, and the configuration in it can name a program that git runs. */
const GIT_SETTINGS = [
	["core.fsmonitor", "false"],
	["safe.bareRepository", "explicit"],
] as const;

/** The environment for a git command that must read the repository of its own working directory: the variables a hook exports make
 *  git read the repository the hook itself runs in, so each git call that reads or builds another repository removes them, with the
 *  settings of the command that ran the hook, which git would read after GIT_SETTINGS. */
export function gitEnv(): NodeJS.ProcessEnv {
	const env = { ...shellEnvironment() };
	for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX", "GIT_OBJECT_DIRECTORY", "GIT_COMMON_DIR", "GIT_CONFIG_PARAMETERS"]) delete env[name];
	const stated = env.GIT_CONFIG_COUNT === undefined ? 0 : Number(env.GIT_CONFIG_COUNT);
	const settings = GIT_SETTINGS.flatMap(([key, value], at) => [
		[`GIT_CONFIG_KEY_${stated + at}`, key],
		[`GIT_CONFIG_VALUE_${stated + at}`, value],
	]);
	return { ...env, GIT_CONFIG_COUNT: String(stated + GIT_SETTINGS.length), ...Object.fromEntries(settings) };
}

/** The environment for a git command that reads the repository whose top is `top`, and none above it where `top` holds no repository. */
const repositoryEnv = (top: string): NodeJS.ProcessEnv => ({ ...gitEnv(), GIT_CEILING_DIRECTORIES: dirname(realpathSync(top)) });

let installed: boolean | undefined;
/** Whether this host has a git executable, looked for once. A git that is there and fails is one, so its failure is stated where it is run. */
export function gitIsInstalled(): boolean {
	installed ??= Reflect.get(Object(spawnSync("git", ["--version"], { env: gitEnv() }).error), "code") !== "ENOENT";
	return installed;
}

/** Whether this process may start git and the host has one. Without either, git lists no file for it. */
export const listsFiles = (): boolean => (!("permission" in process) || process.permission.has("child")) && gitIsInstalled();

/** Runs a command in the repository whose top is `cwd` and returns its stdout, trimmed. Refuses a git command on a host without git. The environment is repositoryEnv(), so a command run inside a hook
 *  reads the repository the hook runs in, not the hook's own. */
export function runInRepository(exe: string, cwd: string, args: string[]): string {
	if (exe === "git" && !gitIsInstalled()) throw refusalError(checkoutNeeded("path", cwd));
	return execFileSync(exe, args, { cwd, encoding: "utf-8", env: repositoryEnv(cwd) }).trim();
}

/** The paths `git ls-files` lists with `flags` under `paths` of the repository at `root`. Throws where git doesn't list them, naming the remedy. */
function lsFiles(root: string, flags: readonly string[], paths: readonly string[]): string[] {
	const pathspecs = paths.map((path) => (path === "" ? ROOT : path));
	try {
		const listed = execFileSync("git", ["ls-files", ...flags, "-z", "--", ...pathspecs], { cwd: root, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024, env: repositoryEnv(root) });
		return listed.split("\0").filter((file) => file !== "");
	} catch (e) {
		throw new Error(`git couldn't list the files of ${root}: ${errorDetail(e)}. The directory must be inside a git checkout.`);
	}
}

/** The files under `paths` of the repository at `root`, by their paths from `root`, sorted. Throws where git doesn't list them, naming
 *  the remedy. */
export function listedFiles(root: string, paths: readonly string[]): string[] {
	const listed = lsFiles(root, ["--cached", "--others", "--exclude-standard"], paths);
	return [...new Set(listed.filter((file) => existsSync(join(root, file))))].sort();
}

/** Returns whether git would list a file made at `path` of the repository at `root`: git doesn't ignore it, and it isn't in the directory of git's own data,
 *  which a file system may name in another case. Throws where git can't tell. */
export function listsNewFile(root: string, path: string): boolean {
	if (path.split(sep).some((segment) => segment.toLowerCase() === GIT_DIR)) return false;
	const { status, stderr, error } = spawnSync("git", ["check-ignore", "--quiet", "--", `${ROOT}${sep}${path}`], { cwd: root, encoding: "utf-8", env: repositoryEnv(root) });
	if (status !== 0 && status !== 1) throw new Error(`git couldn't tell whether it ignores ${path} of ${root}: ${error === undefined ? stderr.trim() : errorDetail(error)}`);
	return status === 1;
}

/** The files under `path` of the repository at `root` that git tracks, by their paths from `root`. */
export const trackedFiles = (root: string, path: string): string[] => lsFiles(root, ["--cached"], [path]);

/** The files under `path` of the repository at `root` that git doesn't track, those it ignores among them, by their paths from `root`. */
export const untrackedFiles = (root: string, path: string): string[] => lsFiles(root, ["--others"], [path]);
