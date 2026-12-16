/**
 * The unit project's setup: the process's worker pool runs each task in the test's thread, so a unit test that proves a step or
 * reads source reach runs the same task modules without starting worker threads.
 */
import { vi } from "vitest";
import { inThreadPool } from "../workers/adapters/in-thread-pool.js";

vi.mock("@haibun/core/lib/workers/adapters/piscina-pool.js", async (importActual) => {
	const actual = await importActual<typeof import("../workers/adapters/piscina-pool.js")>();
	const pool = inThreadPool(actual.runOverChannel);
	return { ...actual, workerPool: () => pool, residentPool: () => pool };
});
