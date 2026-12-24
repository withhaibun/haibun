// Tests what a supervisor reads from a run's events, and the line that states how a suite's config ended.
import { describe, expect, it } from "vitest";
import { INITIAL_ACTUALITY } from "@haibun/core/lib/actuality/machines/actuality.js";
import { emptyOutcome, endedLine, readRunEvents } from "./run-outcome.js";

describe("a supervised run's events", () => {
	it("state why one couldn't be read where a line isn't an event, since a run writes nothing else to its supervisor", () => {
		for (const line of ["prose", "{}", '{"kind":1}']) {
			const outcome = emptyOutcome();
			readRunEvents(outcome, `${line}\n`);
			expect(outcome.unread, line).toBeDefined();
			expect(outcome.actuality, line).toEqual(INITIAL_ACTUALITY);
		}
	});
});

describe("the line that states how a config ended", () => {
	it("states the features, the failed steps, the exit status and the time its process took in seconds with one decimal", () => {
		expect(endedLine("[tests-ask]", INITIAL_ACTUALITY, 0, { tookMs: 3449, waitedMs: 0 })).toMatch(
			/^\[tests-ask\] \S+ 0 features ran, 0 steps failed, exit 0, its process took 3\.4 s$/,
		);
		expect(endedLine("[tests-ask]", INITIAL_ACTUALITY, 1, { tookMs: 12_960, waitedMs: 50 })).toMatch(/exit 1, its process took 13\.0 s$/);
	});

	it("states how long the config waited to start where it waited", () => {
		expect(endedLine("[tests-ask]", INITIAL_ACTUALITY, 0, { tookMs: 3449, waitedMs: 6040 })).toMatch(/its process took 3\.4 s, after 6\.0 s waiting$/);
	});
});
