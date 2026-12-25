import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Waypoints and ensure": [
		feature({ feature: "Waypoints and ensure" }),
		`A waypoint is a rule: its outcome holds where its proof holds, and its wayfare is the plan that makes the proof hold, a postcondition and the routine that establishes it, as in [Design by Contract](https://www.eiffel.com/values/design-by-contract/introduction/). Ensure reads P or, failing P, the wayfare and then P. A line unifies with a rule's outcome through the outcome's pattern, and the logic engine applies the rule.`,

		scenario({ scenario: "Ensure runs the wayfare only where the proof fails" }),
		'given runs as "0"',
		wayfareHeading("Count a run"),
		"given runs as runs + 1",
		'waypoint Runs are counted with variable runs is "1"',
		"ensure Runs are counted",
		"ensure Runs are counted",
		'variable runs is "1"',

		scenario({ scenario: "A waypoint binds its placeholder to the argument" }),
		"Ensure applies the waypoint whose outcome the line matches, and runs only that waypoint's wayfare.",
		wayfareHeading("Greet someone"),
		"given greeted as {who}",
		"waypoint Greeted {who} with variable greeted is {who}",
		wayfareHeading("Wave to someone"),
		"given waved as {who}",
		"waypoint Waved to {who} with variable waved is {who}",
		'ensure Greeted "Ada"',
		'variable greeted is "Ada"',
		"not that variable waved exists",

		scenario({ scenario: "A goal unifies with a waypoint's outcome, whose placeholder names a domain" }),
		'declare set meal as "dinner" and "lunch"',
		wayfareHeading("Make a meal ready"),
		'given {m} as "ready"',
		'waypoint {m:meal} is ready with variable {m} is "ready"',
		"ensure dinner is ready",
		'variable dinner is "ready"',
		"not that variable lunch exists",

		scenario({ scenario: "A waypoint's outcome in a proof is a goal that starts a sub-proof" }),
		"The proof of the goal's rule is proved beneath it, and the rule's wayfare doesn't run.",
		wayfareHeading("Cook supper"),
		'given cooked as "yes"',
		'waypoint Supper is cooked with variable cooked is "yes"',
		wayfareHeading("Serve supper"),
		'given served as "yes"',
		"waypoint Supper is served with Supper is cooked",
		"unknown whether ensure Supper is served",
		'variable served is "yes"',
		"not that variable cooked exists",

		scenario({ scenario: "Ensure is unknown where the wayfare doesn't make the proof hold" }),
		"A goal whose proof doesn't hold is unknown without a stated falsity.",
		wayfareHeading("Leave it unset"),
		'given left as "no"',
		'waypoint It is set with variable left is "yes"',
		"unknown whether ensure It is set",

		scenario({ scenario: "A declaration a step saves runs its waypoint's wayfare" }),
		"A saved declaration lists its lines as a feature states them: the wayfare's lines, then the waypoint line.",
		'save declaration ["given knocks as \\"2\\"", "waypoint Knock twice"]',
		'run the saved waypoint "Knock twice"',
		'variable knocks is "2"',

		scenario({ scenario: "A failed ensure states the first goal it couldn't prove" }),
		wayfareHeading("Leave it open"),
		'given open as "no"',
		'waypoint It is closed with variable open is "yes"',
		"given unmet as show derivation of ensure It is closed",
		'variable unmet.firstUnmet is "variable open is \\"yes\\""',
	],
};
