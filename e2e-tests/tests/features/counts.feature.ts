import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";

export const features: TKirejiExport = {
	"Counts feature": [
		`Demonstrate counting with waypoints and variables.`,
		`The wayfare 'counts' sets a counter variable to its sum with one and uses a waypoint to check if it has reached a target number.`,

		`
Background:
set counter as number to 0
${FEATURE_HEADING.wayfare}: Increment count
set counter to counter + 1
waypoint Count to {num} with variable counter is {num}

Scenario: Use Until to ensure counter reaches 3
until ensure Count to 3 within "5s"
show var counter
variable counter is 3`,
	],
};
