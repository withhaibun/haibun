import { describe, expect, it } from "vitest";
import { waitUntil } from "./polling.js";

/** A clock whose time moves only as a wait passes, by the wait's length, and that holds each wait it was given. */
const steppedClock = () => {
	let at = 0;
	const waits: number[] = [];
	return {
		waits,
		now: () => at,
		wait: (ms: number) => {
			waits.push(ms);
			at += ms;
			return Promise.resolve();
		},
	};
};

describe("waitUntil", () => {
	it("returns the first value the check returns, after a wait of everyMs between checks", async () => {
		const clock = steppedClock();
		let checks = 0;
		expect(await waitUntil(clock, 1_000, 100, () => Promise.resolve(++checks === 3 ? "ready" : undefined))).toBe("ready");
		expect(clock.waits).toEqual([100, 100]);
	});

	it("returns undefined once withinMs passes, after a last check at the deadline", async () => {
		const clock = steppedClock();
		let checks = 0;
		expect(await waitUntil(clock, 300, 100, () => Promise.resolve((checks++, undefined)))).toBeUndefined();
		expect(checks).toBe(4);
	});
});
