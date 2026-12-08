// Tests the line that states how a suite's config ended.
import { describe, expect, it } from "vitest";
import { INITIAL_ACTUALITY } from "@haibun/core/lib/actuality/machines/actuality.js";
import { endedLine } from "./run-outcome.js";

describe("the line that states how a config ended", () => {
	it("states the features, the failed steps, the exit status and the time taken in seconds with one decimal", () => {
		expect(endedLine("[tests-ask]", INITIAL_ACTUALITY, 0, 3449)).toMatch(/^\[tests-ask\] \S+ 0 features ran, 0 steps failed, exit 0, in 3\.4 s$/);
		expect(endedLine("[tests-ask]", INITIAL_ACTUALITY, 1, 12_960)).toMatch(/exit 1, in 13\.0 s$/);
	});
});
