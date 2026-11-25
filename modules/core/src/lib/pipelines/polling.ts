/**
 * Polls a check through a clock until the check returns a value or a deadline passes, as a wait for a process or a container
 * that serves once it starts.
 */
import type { TClock } from "../actuality/ports.js";

/** Reads `check` every `everyMs` through `clock` until it returns a value, and returns that value. Returns undefined where `withinMs`
 *  passes first. */
export async function waitUntil<T>(clock: Pick<TClock, "now" | "wait">, withinMs: number, everyMs: number, check: () => Promise<T | undefined>): Promise<T | undefined> {
	const deadline = clock.now() + withinMs;
	for (;;) {
		const value = await check();
		if (value !== undefined) return value;
		if (clock.now() >= deadline) return undefined;
		await clock.wait(everyMs);
	}
}
