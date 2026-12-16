import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

/** The outcomes of the test runner's waypoints, which a feature states and each waypoint below declares. */
export const testRuns = {
	pass: (where: string, limit: string) => `the tests in ${where} pass within ${limit}`,
};

export const backgrounds: TKirejiExport = {
	"Test runs": [
		"The tests of a base pass where a test run of every feature in it ends passed within the limit a feature states, a length of time such as 120s. A test run that doesn't pass ends the wait at once with its last output.",
		wayfareHeading("Run the tests of a base to their end"),
		"run all the tests in {where}",
		"until the test run has passed within {limit}",
		`waypoint ${testRuns.pass("{where}", "{limit}")}`,
	],
};
