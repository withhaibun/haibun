/** Whether the instance can serve: what it serves from responds, in time, and many requests read it once. */
import { describe, expect, it } from "vitest";
import { Health } from "./health.js";

/** A clock the test moves, whose one wait ends as `passes` is called. */
function clockOfTest() {
	const state = { now: 0, waits: [] as (() => void)[] };
	return { state, clock: { now: () => state.now, after: (_ms: number, run: () => void) => (state.waits.push(run), () => undefined) } };
}

describe("whether the instance can serve", () => {
	it("holds where everything it serves from responds, and not where one doesn't", async () => {
		const { clock } = clockOfTest();
		const responding = { responds: async () => undefined };
		expect(await new Health(() => [responding, responding], clock).serves()).toBe(true);
		expect(await new Health(() => [responding, { responds: () => Promise.reject(new Error("the store is stopped")) }], clock).serves()).toBe(false);
	});

	it("doesn't hold where one responds in no time", async () => {
		const { state, clock } = clockOfTest();
		const serves = new Health(() => [{ responds: () => new Promise<void>(() => undefined) }], clock).serves();
		for (const pass of state.waits) pass();
		expect(await serves).toBe(false);
	});

	it("is read once for the requests of one second, and again after it", async () => {
		const { state, clock } = clockOfTest();
		let reads = 0;
		const health = new Health(() => [{ responds: async () => void reads++ }], clock);
		await Promise.all([health.serves(), health.serves(), health.serves()]);
		expect(reads).toBe(1);
		state.now = 1_000;
		await health.serves();
		expect(reads).toBe(2);
	});
});
