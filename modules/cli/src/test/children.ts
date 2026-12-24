/** The child processes of a test: event emitters with the streams a supervisor reads, which emit what a test emits as a child process does. */
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { TSupervisedChild } from "../ports.js";

/** A child process with `fields`, which hasn't exited. */
export const aChild = (fields: Record<string, unknown> = {}): TSupervisedChild =>
	Object.assign(new EventEmitter(), {
		stdout: new PassThrough(),
		stderr: new PassThrough(),
		events: new PassThrough(),
		exitCode: null,
		signalCode: null,
		...fields,
	}) as unknown as TSupervisedChild;

/** Ends `child` as a child process ends: with the exit code `code`, or by the signal it names. */
export function endChild(child: TSupervisedChild, code: number | NodeJS.Signals): void {
	const [exitCode, signalCode] = typeof code === "number" ? [code, null] : [null, code];
	Object.assign(child, { exitCode, signalCode });
	child.emit("exit", exitCode, signalCode);
}

/** A child process that writes each part of `said` to the stream it names, once the part before it is read, and exits with `code`. */
export function endingChild(said: readonly (readonly ["events" | "stdout" | "stderr", string])[], code: number): TSupervisedChild {
	const streams = { events: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() };
	const child = aChild(streams);
	setImmediate(async () => {
		for (const [stream, text] of said) {
			streams[stream].write(text);
			await new Promise((read) => setImmediate(read));
		}
		for (const stream of Object.values(streams)) stream.end();
		endChild(child, code);
		streams.stdout.once("close", () => setImmediate(() => child.emit("close", code)));
	});
	return child;
}
