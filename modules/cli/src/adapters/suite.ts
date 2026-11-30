/**
 * The runs of a suite's configs: the built cli, started from a directory in its own process, each line of its output marked with its
 * config. A run ends its process, and each holds its own options and steppers, so each config of a suite runs in a process of its own,
 * and a suite runs as many at once as this host's processors hold.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import os from "node:os";
import readline from "node:readline";
import type { Readable, Writable } from "node:stream";
import { getSteppers } from "@haibun/core/lib/adapters/workspace-lib.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import type { AStepper, IHasOptions } from "@haibun/core/lib/astepper.js";
import type { TSuite } from "../ports.js";

/** The processors a config's run occupies: its process, its browser and the instances its features start. */
const PROCESSORS_PER_CONFIG = 4;

/** A child's output stream that this process reads, so it marks each line. */
const PIPED = "pipe";

/** Writes each line of `from` to `to`, marked with `label`. */
const marked = (from: Readable, to: Writable, label: string) => readline.createInterface({ input: from }).on("line", (line) => to.write(`${label} ${line}\n`));

export const suiteRuns: TSuite = {
	run: (args, cwd, label) => {
		const child = spawn(process.execPath, [createRequire(import.meta.url).resolve("@haibun/cli"), ...args], { cwd, stdio: ["inherit", PIPED, PIPED] });
		marked(child.stdout, process.stdout, label);
		marked(child.stderr, process.stderr, label);
		return new Promise((resolve, reject) => {
			child.on("error", reject);
			child.on("exit", (code, signal) => (code === null ? reject(new Error(`${args.join(" ")} ended on ${signal}`)) : resolve(code)));
		});
	},
	concurrency: Math.max(1, Math.floor(os.availableParallelism() / PROCESSORS_PER_CONFIG)),
	portOptions: async (steppers) =>
		(await getSteppers([...steppers])).flatMap((Stepper) => {
			const { options }: AStepper & IHasOptions = new Stepper();
			return options === undefined
				? []
				: Object.entries(options).flatMap(([name, { port }]) => (port === undefined ? [] : [{ option: getStepperOptionName(Stepper, name), unset: port.unset }]));
		}),
};
