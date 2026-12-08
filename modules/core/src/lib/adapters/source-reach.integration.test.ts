// Tests that a worker reads the sources a config's features can read as the process does, and leaves the process's event loop free.
import { describe, expect, it } from "vitest";
import { POOL_MODE, piscinaPool } from "../workers/adapters/piscina-pool.js";
import { sourceReach, stepperSources } from "./dependency-state.js";
import { sourceReachIn } from "./source-reach.js";

const SPECL = { steppers: ["variables-stepper", "haibun-stepper"] };

describe("the sources a worker reads for a config", () => {
	it("are the sources the process reads, and are read in a worker while the process's own timers run", { timeout: 60_000 }, async () => {
		const pool = piscinaPool(100, POOL_MODE.queued);
		try {
			let ticks = 0;
			const timer = setInterval(() => ticks++, 5);
			const reached = await sourceReachIn(pool, SPECL, [], process.cwd());
			clearInterval(timer);
			const held = pool.threads();
			const expected = sourceReach(await stepperSources(SPECL, process.cwd()), [], process.cwd());
			expect(reached.bases).toEqual(expected.bases);
			expect(new Map([...reached.steppers].map(([key, files]) => [key, [...files].sort()]))).toEqual(
				new Map([...expected.steppers].map(([key, files]) => [key, [...files].sort()])),
			);
			expect(held, "a worker read them").toBeGreaterThan(0);
			expect(ticks, "the process's timers ran while the worker read").toBeGreaterThan(0);
		} finally {
			await pool.close();
		}
	});
});
