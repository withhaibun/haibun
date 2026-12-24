/**
 * This process's file system, with where a package's export is as Node finds it, and the processes a supervisor starts: a forked cli,
 * which ends with this process, and the lines of its output this process prints.
 */
import nodeFS from "node:fs";
import { fork } from "node:child_process";
import { createRequire } from "node:module";
import readline from "node:readline";
import { superviseChild, terminate } from "@haibun/core/lib/adapters/owned-children.js";
import { describePortOccupant, PROBE_TIMEOUT_MS } from "@haibun/core/lib/adapters/port-occupant.js";
import { packageLocation } from "@haibun/core/lib/adapters/workspace-lib.js";
import { forkedFlags } from "../domains/permission.js";
import type { TConfigFiles, TProcesses } from "../ports.js";

export const fileSystem: TConfigFiles = {
	existsSync: nodeFS.existsSync,
	readdirSync: nodeFS.readdirSync,
	statSync: nodeFS.statSync,
	readFileSync: nodeFS.readFileSync,
	rmSync: nodeFS.rmSync,
	packageLocation: (name, from) => packageLocation(name, from, nodeFS),
};

export const processes: TProcesses = {
	// The built cli runs in plain node, without a test runner's loader flags, and states the warnings this process disables.
	forkCli: (args, { cwd, env }) => {
		const child = fork(createRequire(import.meta.url).resolve("@haibun/cli"), args, { cwd, env, silent: true, execArgv: forkedFlags(process.execArgv) });
		superviseChild(child);
		// A character whose bytes arrive in two chunks is read whole.
		for (const output of [child.stdout, child.stderr]) output?.setEncoding("utf8");
		return child;
	},
	print: (child, label, shown) => {
		for (const [from, to] of [
			[child.stdout, process.stdout],
			[child.stderr, process.stderr],
		] as const)
			if (from !== null) readline.createInterface({ input: from }).on("line", (line) => shown(line) && to.write(`${label} ${line}\n`));
	},
	terminate,
	occupant: (port) => describePortOccupant(port, PROBE_TIMEOUT_MS),
};
