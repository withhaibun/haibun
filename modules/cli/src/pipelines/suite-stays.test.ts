import { afterEach, describe, expect, it, vi } from "vitest";
import { STAY_ALWAYS, STAY_FAILURE } from "@haibun/core/lib/domains/protocol.js";
import { fileSystem } from "../adapters/processes.js";
import { STAY_ENV } from "../domains/run.js";
import { runSuite, suiteStaysRefusal } from "./suite.js";

describe("a suite started to stay", () => {
	afterEach(() => vi.restoreAllMocks());
	const suite = { portOptions: () => Promise.resolve([]), concurrency: 1, rehearsalConcurrency: 1, instanceCapacity: 1 };

	it.each([STAY_ALWAYS, STAY_FAILURE])("is refused before a config starts under %s, since a config that stays never ends its lane", async (stay) => {
		const [said, run] = [vi.spyOn(console, "error").mockImplementation(() => undefined), vi.fn()];
		expect(await runSuite("e2e.json", ["tests"], ["e2e.json"], ".", { [STAY_ENV]: stay }, { fs: fileSystem, suite }, run)).toBe(1);
		expect(run).not.toHaveBeenCalled();
		expect(said.mock.calls.join()).toContain(suiteStaysRefusal("e2e.json", stay));
	});
});
