/**
 * This process's file system, with where a package's export is as Node finds it, and the processes a supervisor starts: a forked cli,
 * which ends with this process, the stream its events arrive on, and the lines of its output this process prints.
 */
import nodeFS from "node:fs";
import { fork, type StdioOptions } from "node:child_process";
import { createRequire } from "node:module";
import readline from "node:readline";
import { Readable } from "node:stream";
import { hasEnded, superviseChild, terminate } from "@haibun/core/lib/adapters/owned-children.js";
import { describePortOccupant, PROBE_TIMEOUT_MS } from "@haibun/core/lib/adapters/port-occupant.js";
import { packageLocation } from "@haibun/core/lib/adapters/workspace-lib.js";
import type { TEventSink } from "@haibun/core/lib/steps/ports.js";
import { forkedFlags } from "../domains/permission.js";
import { EVENTS_DESCRIPTOR, withEventsChannel } from "../domains/run.js";
import type { TConfigFiles, TProcesses } from "../ports.js";

export const fileSystem: TConfigFiles = {
	existsSync: nodeFS.existsSync,
	readdirSync: nodeFS.readdirSync,
	statSync: nodeFS.statSync,
	readFileSync: nodeFS.readFileSync,
	mkdirSync: nodeFS.mkdirSync,
	rmSync: nodeFS.rmSync,
	packageLocation: (name, from) => packageLocation(name, from, nodeFS),
};

/** Writes each event of a supervised run to its supervisor. An event is written whole before the next is, as the console writes a line to a pipe. */
export const supervisorSink: TEventSink = { write: (serialized) => nodeFS.writeFileSync(EVENTS_DESCRIPTOR, `${serialized}\n`) };

/** The streams of a forked cli: its standard streams, then EVENTS_DESCRIPTOR, then the channel `fork` requires. */
const FORKED_STREAMS: StdioOptions = ["pipe", "pipe", "pipe", "pipe", "ipc"];

export const processes: TProcesses = {
	// The built cli runs in plain node, without a test runner's loader flags, and states the warnings this process disables.
	forkCli: (args, { cwd, env }) => {
		const child = fork(createRequire(import.meta.url).resolve("@haibun/cli"), args, {
			cwd,
			env: withEventsChannel(env),
			stdio: FORKED_STREAMS,
			execArgv: forkedFlags(process.execArgv),
		});
		superviseChild(child);
		const events = child.stdio[EVENTS_DESCRIPTOR];
		if (!(events instanceof Readable)) throw new Error(`the forked cli has no stream at the descriptor ${EVENTS_DESCRIPTOR}, which its events arrive on`);
		// A character whose bytes arrive in two chunks is read whole.
		for (const output of [child.stdout, child.stderr, events]) output?.setEncoding("utf8");
		return Object.assign(child, { events });
	},
	print: (child, label) => {
		for (const [from, to] of [
			[child.stdout, process.stdout],
			[child.stderr, process.stderr],
		] as const)
			if (from !== null) readline.createInterface({ input: from }).on("line", (line) => to.write(`${label} ${line}\n`));
	},
	terminate,
	hasEnded,
	occupant: (port) => describePortOccupant(port, PROBE_TIMEOUT_MS),
};
