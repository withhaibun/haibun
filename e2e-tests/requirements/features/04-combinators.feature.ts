import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Combinators and quantifiers": [
		feature({ feature: "Combinators and quantifiers" }),
		`Each combinator has one formal reading in any position: not that holds where its statement is refuted and passes an unknown or a contradiction through, unknown whether holds where its statement is unknown, where is implication, any of is disjunction, some and every quantify over a closed domain, and whenever repeats an activity while its condition holds (logic-stepper.ts).
		Accidental, and replaced by the readings: the comma splitting of any of (logic-stepper.ts:172), the quote stripping (logic-stepper.ts:86), the quantifier's variable that stays set after it (logic-stepper.ts:77), the metric variables named with a slash (logic-stepper.ts:82), the loop count of 1,000 (logic-stepper.ts:125), the outcome a combinator held whatever its statement's verdict, and the speculative mode that marks an expected failure (flow-runner.ts:31).`,

		scenario({ scenario: "Negation, implication and disjunction" }),
		"Essential, for every surface. Source: logic-stepper.ts:148-207.",
		"not that variable neverSet exists",
		'where variable neverSet exists, ends with "not OK"',
		'set present to "yes"',
		'any of "variable neverSet exists, variable present exists"',
		"not that not that variable present exists",

		scenario({ scenario: "Every holds over an empty domain and some doesn't" }),
		"Essential, for the formal model. Source: logic-stepper.ts:232 and logic-stepper.ts:266.",
		'set of Meals is ["dinner", "lunch"]',
		"every meal in Meals is {meal} is in Meals",
		'some meal in Meals is matches {meal} with "din*"',
		'not that every meal in Meals is matches {meal} with "din*"',

		scenario({ scenario: "Quantifiers nest" }),
		"Essential. Source: docs/architecture.md, Quantifiers.",
		'set of Hosts is ["api.example.com", "cdn.example.com"]',
		'set of Allowed is ["example.com"]',
		'every host in Hosts is some domain in Allowed is matches {host} with "*{domain}"',

		scenario({ scenario: "Whenever repeats its action while the condition holds" }),
		"Essential. Source: logic-stepper.ts:120.",
		'ordered set of Count is ["zero", "one", "two"]',
		'set tally as Count to "zero"',
		'whenever variable tally is less than "two", set tally to the value after tally',
		'variable tally is "two"',

		scenario({ scenario: "A negation holds over a refuted statement, and the unknown holds over a statement that is unknown" }),
		"Essential, for the open world. A step that fails is refuted, and a waypoint that ensure proves is unknown where its proof doesn't hold, since a proof that doesn't hold doesn't make its outcome false. Its negation stays unknown. Source: pipelines/prove.ts and rules/waypoints.n3.",
		'set course to "soup"',
		'not that variable course is "salad"',
		wayfareHeading("Prepare a course"),
		'waypoint {course} is raw with variable course is "raw"',
		"unknown whether ensure soup is raw",
		"not that not that unknown whether ensure soup is raw",
		"A negation reads a waypoint through its proof alone and doesn't run its wayfare, so it holds where the proof is refuted.",
		'not that "soup" is raw',

		scenario({ scenario: "A statement writes its records at the access level a combinator states" }),
		"Essential, for a record shared wider than its writer's own level, such as a reply in a group. Each record the statement writes that doesn't state its level, and that the store doesn't hold, is written at the level stated, within what its type declares and its caller may write, so the combinator doesn't widen a caller's authority. Source: capability-context.ts, callWriteLevel, and quad-store.ts.",
		'at access public, set shared to "1"',
		'variable shared is "1"',
		'at access private, set kept to "1"',
		'variable kept is "1"',
	],
};
