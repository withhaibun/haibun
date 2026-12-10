/**
 * The files of a repository as git lists them: those it tracks that the working tree holds, and those it doesn't ignore. A check, a
 * rule and the group runner each read a repository through this one listing, so what git ignores is never read.
 */
import { shellEnvironment } from "../actuality/domains/held-module-options.js";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { errorDetail } from "../domains/util.js";

/** A path from the root, as git reads one: the root itself is `.`. */
const ROOT = ".";

/** The environment for a git command that must read the repository of its own working directory: the variables a hook exports make
 *  git read the repository the hook itself runs in, so each git call that reads or builds another repository removes them. */
export function gitEnv(): NodeJS.ProcessEnv {
	const env = { ...shellEnvironment() };
	for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX", "GIT_OBJECT_DIRECTORY", "GIT_COMMON_DIR"]) delete env[name];
	return env;
}

/** Runs `exe` with `args` in the repository at `root`, without a shell, and returns its stdout trimmed. The command reads the
 *  repository it names through `gitEnv`, so a hook's git variables don't redirect it. */
export function runInRepository(exe: string, root: string, args: readonly string[]): string {
	return execFileSync(exe, args, { cwd: root, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024, env: gitEnv() }).trim();
}

/** The files under `paths` of the repository at `root`, by their paths from `root`, sorted. Throws where git doesn't list them, naming
 *  the remedy. */
export function listedFiles(root: string, paths: readonly string[]): string[] {
	const pathspecs = paths.map((path) => (path === "" ? ROOT : path));
	let listed: string[];
	try {
		listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", ...pathspecs], {
			cwd: root,
			encoding: "utf-8",
			maxBuffer: 64 * 1024 * 1024,
			env: gitEnv(),
		}).split("\0");
	} catch (e) {
		throw new Error(`git doesn't list the files of ${root}: ${errorDetail(e)}. Read the files of a git checkout.`);
	}
	return [...new Set(listed.filter((file) => file !== "" && existsSync(join(root, file))))].sort();
}
