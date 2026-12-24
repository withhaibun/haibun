/** Tests how a child process that a signal ended is awaited, as Node states it: with a signal and without an exit code. */
import { fork } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { testTempDir } from "../test/temp-dir.js";
import { terminate } from "./owned-children.js";

it("doesn't wait for the exit of a child that a signal has already ended", async () => {
	const waiting = join(testTempDir("owned-child-"), "waiting.mjs");
	writeFileSync(waiting, "process.on('message', () => undefined);\n");
	const child = fork(waiting);
	child.kill("SIGKILL");
	await once(child, "exit");
	expect([child.exitCode, child.signalCode]).toEqual([null, "SIGKILL"]);
	await terminate(child);
});
