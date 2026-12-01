/**
 * The runs of a suite's configs: the built cli, started from a directory in its own process, each line of its output marked with its
 * config. A run ends its process, and each holds its own options and steppers, so each config of a suite runs in a process of its own,
 * and a suite runs as many at once as this host's processors hold.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { superviseChild } from "@haibun/core/lib/adapters/owned-children.js";
import nodeFS from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import type { Readable, Writable } from "node:stream";
import { getSteppers } from "@haibun/core/lib/adapters/workspace-lib.js";
import { workspaceRoot } from "@haibun/core/lib/adapters/workspace-lib.js";
import type { TPermission, TSuite } from "../ports.js";
import { grantFlags, PERMISSION_FLAG } from "../domains/permission.js";
import { compileCacheDir } from "../domains/compile-cache.js";
import { declaredPorts } from "../domains/listening-ports.js";

/** The processors a config's run occupies for most of its time: its process and its browser. */
const PROCESSORS_PER_CONFIG = 2;

/** Returns the exit status of `child`, the process of `args`, and rejects where it ends on a signal or doesn't start. */
const exitOf = (child: ChildProcess, args: readonly string[]): Promise<number> =>
	new Promise((resolve, reject) => {
		child.on("error", reject);
		child.on("exit", (code, signal) => (code === null ? reject(new Error(`${args.join(" ")} ended on ${signal}`)) : resolve(code)));
	});

/** A child's output stream that this process reads, so it marks each line. */
const PIPED = "pipe";
/** A child's stream that is this process's own. */
const INHERITED = "inherit";

/** Writes each line of `from` to `to`, marked with `label`. */
const marked = (from: Readable, to: Writable, label: string) => readline.createInterface({ input: from }).on("line", (line) => to.write(`${label} ${line}\n`));

export const suiteRuns: TSuite = {
	run: (args, cwd, label) => {
		const child = spawn(process.execPath, [cliEntry(), ...args], { cwd, stdio: [INHERITED, PIPED, PIPED] });
		superviseChild(child);
		marked(child.stdout, process.stdout, label);
		marked(child.stderr, process.stderr, label);
		return exitOf(child, args);
	},
	concurrency: Math.max(1, Math.floor(os.availableParallelism() / PROCESSORS_PER_CONFIG)),
	portOptions: async (steppers) => declaredPorts(await getSteppers([...steppers])),
};

/** The built cli, which a suite's run and a permitted run start. */
const cliEntry = (): string => createRequire(import.meta.url).resolve("@haibun/cli");

/** Returns the repository that holds `dir`: the nearest directory above it that holds `.git`, or `dir` itself, outside a repository. */
function repositoryOf(dir: string): string {
	for (let at = dir; ; at = path.dirname(at)) {
		if (nodeFS.existsSync(path.join(at, ".git"))) return at;
		if (path.dirname(at) === at) return dir;
	}
}

/** Returns the packages a directory of node_modules links to elsewhere, each by its real path, scoped packages among them. */
function linkedPackages(nodeModules: string): string[] {
	if (!nodeFS.existsSync(nodeModules)) return [];
	return nodeFS.readdirSync(nodeModules, { withFileTypes: true }).flatMap((entry) => {
		const at = path.join(nodeModules, entry.name);
		if (entry.name.startsWith("@") && entry.isDirectory()) return linkedPackages(at);
		return entry.isSymbolicLink() ? [nodeFS.realpathSync(at)] : [];
	});
}

/** The host's shared temporary directory. */
const SHARED_TMP = "/tmp";

/** The directory of the browsers Playwright launches, which a run reads where it holds one. */
const playwrightBrowsers = (env: NodeJS.ProcessEnv): string => env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(os.homedir(), ".cache", "ms-playwright");

/** A run's permissions under Node's permission model, read from this host: whether this process holds them, the code a run reads and
 *  the scratch it writes, and a command line's process under them. */
export const permission: TPermission = {
	held: () => process.permission !== undefined,
	stated: () => process.execArgv.filter((flag) => flag === PERMISSION_FLAG || flag.startsWith("--allow-")),
	codeRoots: (env) => {
		const repositories = [workspaceRoot, ...linkedPackages(path.join(workspaceRoot, "node_modules"))].map(repositoryOf);
		const browsers = playwrightBrowsers(env);
		return [...new Set([...repositories, ...(nodeFS.existsSync(browsers) ? [browsers] : [])])];
	},
	// The host's shared temporary directory, where a tool or a feature writes by its name, beside the one TMPDIR names.
	scratch: (env) => [...new Set([os.tmpdir(), SHARED_TMP])].concat(compileCacheDir(env, os.homedir())),
	run: (args, grants, cwd, env) => {
		// The permitted process ends with this one, as every child this process starts does, so a launcher that ends it leaves its ports free.
		const child = spawn(process.execPath, [...grantFlags(grants), cliEntry(), ...args], { cwd, env, stdio: INHERITED });
		superviseChild(child);
		return exitOf(child, args);
	},
};
