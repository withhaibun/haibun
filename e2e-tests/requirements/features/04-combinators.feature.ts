import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Combinators and quantifiers": [
		feature({ feature: "Combinators and quantifiers" }),
		`Each combinator has one formal reading in any position: didn't holds where its statement is refuted and is unknown where it is unknown, where is implication, any of is disjunction, maybe is P or true, some and every quantify over a closed domain, and whenever repeats an activity while its condition holds (logic-stepper.ts).
		Accidental, and replaced by the readings: the comma splitting of any of (logic-stepper.ts:172), the quote stripping (logic-stepper.ts:86), the quantifier's variable that stays set after it (logic-stepper.ts:77), the metric variables named with a slash (logic-stepper.ts:82), the loop count of 1,000 (logic-stepper.ts:125), the maybe-outcome product (logic-stepper.ts:13) and the speculative mode that marks an expected failure (flow-runner.ts:31).`,

		scenario({ scenario: "Negation, implication, disjunction and maybe" }),
		"Essential, for every surface. Source: logic-stepper.ts:148-207.",
		"didn't variable neverSet exists",
		'where variable neverSet exists, ends with "not OK"',
		'set present to "yes"',
		'any of "variable neverSet exists, variable present exists"',
		"maybe variable neverSet exists",
		"didn't didn't variable present exists",

		scenario({ scenario: "Every holds over an empty domain and some doesn't" }),
		"Essential, for the formal model. Source: logic-stepper.ts:232 and logic-stepper.ts:266.",
		'set of Meals is ["dinner", "lunch"]',
		"every meal in Meals is {meal} is in Meals",
		'some meal in Meals is matches {meal} with "din*"',
		'didn\'t every meal in Meals is matches {meal} with "din*"',

		scenario({ scenario: "Quantifiers nest" }),
		"Essential. Source: docs/architecture.md, Quantifiers.",
		'set of Hosts is ["api.example.com", "cdn.example.com"]',
		'set of Allowed is ["example.com"]',
		'every host in Hosts is some domain in Allowed is matches {host} with "*{domain}"',

		scenario({ scenario: "Whenever repeats its action while the condition holds" }),
		"Essential. Source: logic-stepper.ts:120.",
		'ordered set of Count is ["zero", "one", "two"]',
		'set tally as Count to "zero"',
		'whenever variable tally is less than "two", increment tally',
		'variable tally is "two"',

		scenario({ scenario: "A negation states whether its statement is refuted or unknown" }),
		"Essential, for the open world. A step that fails is refuted, and a waypoint whose proof doesn't hold is unknown, since a proof that doesn't hold doesn't make its head false. Source: pipelines/prove.ts and rules/waypoints.n3.",
		'set course to "soup"',
		'didn\'t variable course is "salad"',
		'set salad status from maybe variable course is "salad"',
		'variable salad status.verdict is "refuted"',
		wayfareHeading("Prepare a course"),
		'waypoint {course} is raw with variable course is "raw"',
		"set soup status from maybe ensure soup is raw",
		'variable soup status.verdict is "unknown"',

		scenario({ scenario: "A statement writes its records at the access level a combinator states" }),
		"Essential, for a record shared wider than its writer's own level, such as a reply in a group. Each record the statement writes that doesn't state its level, and that the store doesn't hold, is written at the level stated, within what its type declares and its caller may write, so the combinator doesn't widen a caller's authority. Source: capability-context.ts, callWriteLevel, and quad-store.ts.",
		'at access public, set shared to "1"',
		'variable shared is "1"',
		'at access private, set kept to "1"',
		'variable kept is "1"',
	],
};
