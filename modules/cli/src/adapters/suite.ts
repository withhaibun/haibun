/**
 * A run of one config of a suite: the built cli, started from a directory in its own process with the output of this process. A
 * run ends its process, and each holds its own options and steppers, so each config of a suite runs in a process of its own.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import type { TSuite } from "../ports.js";

export const suiteRuns: TSuite = {
	run: (args, cwd) => {
		const child = spawn(process.execPath, [createRequire(import.meta.url).resolve("@haibun/cli"), ...args], { cwd, stdio: "inherit" });
		return new Promise((resolve, reject) => {
			child.on("error", reject);
			child.on("exit", (code, signal) => (code === null ? reject(new Error(`${args.join(" ")} ended on ${signal}`)) : resolve(code)));
		});
	},
};
