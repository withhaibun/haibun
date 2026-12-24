/** A supervised process writes its events to a descriptor that no program it starts holds, so a program can't state an event. */
import { spawn } from "node:child_process";
import { text } from "node:stream/consumers";
import type { Readable } from "node:stream";
import { expect, it } from "vitest";
import { EVENTS_DESCRIPTOR } from "../domains/run.js";

/** What a program writes where it holds its parent's descriptor. */
const STATED = "stated by a program";

it("closes the descriptor of a supervised process's events in each program the process starts", async () => {
	const program = ["sh", ["-c", `echo "${STATED}" >&${EVENTS_DESCRIPTOR}`], { stdio: "inherit" }];
	const supervised = `const { status } = require("node:child_process").spawnSync(...${JSON.stringify(program)}); require("node:fs").writeFileSync(${EVENTS_DESCRIPTOR}, JSON.stringify({ status }));`;
	const child = spawn(process.execPath, ["-e", supervised], { stdio: ["ignore", "ignore", "ignore", "pipe"] });
	const written = await text(child.stdio[EVENTS_DESCRIPTOR] as Readable);
	expect(written, "the process holds the descriptor, and its program doesn't").not.toContain(STATED);
	expect(JSON.parse(written).status, "the program's write is refused").toBeGreaterThan(0);
});
