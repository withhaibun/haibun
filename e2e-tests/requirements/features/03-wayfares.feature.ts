import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Waypoints and ensure": [
		feature({ feature: "Waypoints and ensure" }),
		`A waypoint is a rule: its outcome holds where its proof holds, and its wayfare is the plan that makes the proof hold. Ensure reads P or, failing P, the wayfare and then P. A line unifies with a rule's outcome through the outcome's pattern, and the logic engine applies the rule (wayfare-stepper.ts, apply; haibun.pl, applied).
		Accidental, and replaced by the rules: a step for each waypoint and its pattern rewriting, the step swapping per feature, and the scanning of the lines around each waypoint.`,

		scenario({ scenario: "Ensure runs the wayfare only where the proof fails" }),
		"Essential, for features and saved waypoints. Source: wayfare-stepper.ts:269.",
		'set runs to "0"',
		wayfareHeading("Count a run"),
		"set runs to runs + 1",
		'waypoint Runs are counted with variable runs is "1"',
		"ensure Runs are counted",
		"ensure Runs are counted",
		'variable runs is "1"',

		scenario({ scenario: "A waypoint binds its placeholder to the argument" }),
		"Essential. Ensure applies the waypoint whose outcome the line matches, and runs only that waypoint's wayfare. Source: wayfare-stepper.ts:612.",
		wayfareHeading("Greet someone"),
		"set greeted to {who}",
		"waypoint Greeted {who} with variable greeted is {who}",
		wayfareHeading("Wave to someone"),
		"set waved to {who}",
		"waypoint Waved to {who} with variable waved is {who}",
		'ensure Greeted "Ada"',
		'variable greeted is "Ada"',
		"not that variable waved exists",

		scenario({ scenario: "A goal unifies with a waypoint's outcome, whose placeholder names a domain" }),
		"Essential, for the formal model.",
		'set of meal is ["dinner", "lunch"]',
		wayfareHeading("Make a meal ready"),
		'set {m} to "ready"',
		'waypoint {m:meal} is ready with variable {m} is "ready"',
		"ensure dinner is ready",
		'variable dinner is "ready"',
		"not that variable lunch exists",

		scenario({ scenario: "A waypoint's outcome in a proof is a goal that starts a sub-proof" }),
		"Essential. The proof of the goal's rule is proved beneath it, and the rule's wayfare doesn't run. Source: haibun.pl, plan(prove).",
		wayfareHeading("Cook supper"),
		'set cooked to "yes"',
		'waypoint Supper is cooked with variable cooked is "yes"',
		wayfareHeading("Serve supper"),
		'set served to "yes"',
		"waypoint Supper is served with Supper is cooked",
		"unknown whether ensure Supper is served",
		'variable served is "yes"',
		"not that variable cooked exists",

		scenario({ scenario: "Ensure is unknown where the wayfare doesn't make the proof hold" }),
		"Essential. A goal whose proof doesn't hold is unknown without a stated falsity. Source: wayfare-stepper.ts:632.",
		wayfareHeading("Leave it unset"),
		'set left to "no"',
		'waypoint It is set with variable left is "yes"',
		"unknown whether ensure It is set",

		scenario({ scenario: "A declaration a step saves runs its waypoint's wayfare" }),
		"Essential, for a model's turn saved as a waypoint and run again. A saved declaration lists its lines as a feature states them: the wayfare's lines, then the waypoint line. Source: wayfare-stepper.ts, saveDeclaration.",
		'save declaration ["set knocks to \\"2\\"", "waypoint Knock twice"]',
		'run the saved waypoint "Knock twice"',
		'variable knocks is "2"',

		scenario({ scenario: "A failed ensure states the first goal it couldn't prove" }),
		"Essential, for people and models.",
		wayfareHeading("Leave it open"),
		'set open to "no"',
		'waypoint It is closed with variable open is "yes"',
		'set unmet from show derivation of "ensure It is closed"',
		'variable unmet.firstUnmet is "variable open is \\"yes\\""',
	],
};
