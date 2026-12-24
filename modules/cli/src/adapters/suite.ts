/**
 * The lanes of a suite's configs on this host, and a run's permissions under Node's permission model. A suite's supervisor starts each
 * config's run in a process of its own, since a run ends its process and holds its own options and steppers, and a suite runs as many
 * at once as this host's processors hold.
 */
import { type ChildProcess, spawn, type StdioOptions } from "node:child_process";
import { holdReadsHosts } from "@haibun/core/lib/adapters/egress-gate.js";
import { superviseChild } from "@haibun/core/lib/adapters/owned-children.js";
import { checkoutOf } from "@haibun/core/lib/adapters/source-files.js";
import nodeFS from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { getSteppers } from "@haibun/core/lib/adapters/workspace-lib.js";
import { workspaceRoot } from "@haibun/core/lib/adapters/workspace-lib.js";
import * as z from "zod";
import { PROCESS_GRANT } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TPermission, TSuite } from "../ports.js";
import { grantFlags, PERMISSION_FLAG, PERMITTED_OUTPUT, type TPermittedOutput } from "../domains/permission.js";
import { EVENTS_DESCRIPTOR, withEventsChannel } from "../domains/run.js";
import { compileCacheDir } from "../domains/compile-cache.js";
import { declaredPorts } from "../domains/listening-ports.js";

/** The processors a config's run occupies for most of its time: its process and its browser. A rehearsal opens no browser. */
const PROCESSORS_PER_CONFIG = 2;
const PROCESSORS_PER_REHEARSAL = 1;
const concurrencyFor = (processorsPerConfig: number): number => Math.max(1, Math.floor(os.availableParallelism() / processorsPerConfig));

/** Returns the exit status of `child`, the process of `args`, and rejects where it ends on a signal or doesn't start. */
const exitOf = (child: ChildProcess, args: readonly string[]): Promise<number> =>
	new Promise((resolve, reject) => {
		child.on("error", reject);
		child.on("exit", (code, signal) => (code === null ? reject(new Error(`${args.join(" ")} ended on ${signal}`)) : resolve(code)));
	});

/** A child's stream that is this process's own. */
const INHERITED = "inherit";
/** A child's stream that this process doesn't connect. */
const IGNORED = "ignore";
/** The streams of a permitted process by what it shows of its output. */
const PERMITTED_STREAMS: Readonly<Record<TPermittedOutput, StdioOptions>> = {
	[PERMITTED_OUTPUT.all]: INHERITED,
	[PERMITTED_OUTPUT.supervised]: [INHERITED, INHERITED, INHERITED, EVENTS_DESCRIPTOR],
	[PERMITTED_OUTPUT.errors]: [IGNORED, IGNORED, INHERITED],
};

/** What a report of a run's grants states: the process grants, or why they weren't read. */
const GrantsReportSchema = z.union([z.object({ grants: z.array(z.enum(Object.values(PROCESS_GRANT))) }), z.object({ failure: z.string() })]);

export const suiteLanes: TSuite = {
	concurrency: concurrencyFor(PROCESSORS_PER_CONFIG),
	rehearsalConcurrency: concurrencyFor(PROCESSORS_PER_REHEARSAL),
	// The host's processors are what its instances share: a lane holds PROCESSORS_PER_INSTANCE of them for every instance its configs declare,
	// until its last config ends, so a config that launches several at once doesn't share the host with every other config's instances.
	instanceCapacity: os.availableParallelism(),
	portOptions: async (steppers) => declaredPorts(await getSteppers([...steppers])),
};

/** The built cli, which a permitted run starts. */
const cliEntry = (): string => createRequire(import.meta.url).resolve("@haibun/cli");

/** Returns the repository that holds `dir`: the nearest directory above it that holds `.git`, or `dir` itself, outside a repository. */
const repositoryOf = (dir: string): string => checkoutOf(dir) ?? dir;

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
	// Node defines `process.permission` only where the permission model is on, which its declaration doesn't state.
	held: () => "permission" in process,
	stated: () => process.execArgv.filter((flag) => flag === PERMISSION_FLAG || flag.startsWith("--allow-")),
	codeRoots: (env) => {
		const repositories = [workspaceRoot, ...linkedPackages(path.join(workspaceRoot, "node_modules"))].map(repositoryOf);
		const browsers = playwrightBrowsers(env);
		return [...new Set([...repositories, ...(nodeFS.existsSync(browsers) ? [browsers] : [])])];
	},
	// The host's shared temporary directory, where a tool or a feature writes by its name, beside the one TMPDIR names.
	scratch: (env) => [...new Set([os.tmpdir(), SHARED_TMP])].concat(compileCacheDir(env, os.homedir())),
	run: (args, grants, cwd, given, output) => {
		// The permitted process ends with this one, as every child this process starts does, so a launcher that ends it leaves its ports free.
		const env = output === PERMITTED_OUTPUT.supervised ? withEventsChannel(given) : given;
		const child = spawn(process.execPath, [...grantFlags(grants), cliEntry(), ...args], { cwd, env, stdio: PERMITTED_STREAMS[output] });
		superviseChild(child);
		return exitOf(child, args);
	},
	holdReadsHosts,
	reportGrants: (file, report) => nodeFS.writeFileSync(file, JSON.stringify(report)),
	reportedGrants: (file) => (nodeFS.existsSync(file) ? GrantsReportSchema.parse(JSON.parse(nodeFS.readFileSync(file, "utf-8"))) : undefined),
};
