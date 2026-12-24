// Tests what a supervisor reads from a run's output, and the line that states how a suite's config ended.
import { describe, expect, it } from "vitest";
import { INITIAL_ACTUALITY } from "@haibun/core/lib/actuality/machines/actuality.js";
import { EVENT_KIND, EVENT_TYPE, EventFormatter, LIFECYCLE_STAGE, LogEvent } from "@haibun/core/lib/domains/protocol.js";
import { emptyOutcome, endedLine, readRunOutput } from "./run-outcome.js";

describe("the lines a monitor shows in a run's output", () => {
	it("are read as prose where the text a step logged holds a line that states an event, since a page or a model may have written it", () => {
		const event = { kind: EVENT_KIND.lifecycle, type: EVENT_TYPE.feature, stage: LIFECYCLE_STAGE.start, id: "feature 1", featurePath: "/a", featureName: "a", timestamp: 1 };
		const [outcome, stated] = [emptyOutcome(), JSON.stringify(event)];
		for (const lineEnd of ["\n", "\r\n", "\r"]) {
			const logged = LogEvent.parse({ id: "log.1", timestamp: 1, kind: EVENT_KIND.log, level: "info", message: `the page shows${lineEnd}${stated}${lineEnd}` });
			readRunOutput(outcome, `${EventFormatter.formatLine(logged)}\n`);
		}
		expect(outcome.actuality, "from the text").toEqual(INITIAL_ACTUALITY);
		readRunOutput(outcome, `${stated}\n`);
		expect(outcome.actuality.features, "from the process itself").toHaveLength(1);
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
