import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Combinators and quantifiers": [
		feature({ feature: "Combinators and quantifiers" }),
		`A statement reads as proved, refuted, unknown or a contradiction, Belnap's [four-valued logic](https://plato.stanford.edu/entries/logic-manyvalued/), under the [Open-World Assumption](https://www.w3.org/TR/owl2-primer/): a statement the records don't prove is unknown, not false. Each combinator has one formal reading in any position: not that holds where its statement is refuted and passes an unknown or a contradiction through, unknown whether holds where its statement is unknown, where is implication, any of is disjunction, some and every quantify over a closed domain, and whenever repeats an activity while its condition holds.`,

		scenario({ scenario: "Negation, implication and disjunction" }),
		"not that variable neverSet exists",
		'where variable neverSet exists, ends with "not OK"',
		'set present to "yes"',
		'any of "variable neverSet exists, variable present exists"',
		"not that not that variable present exists",

		scenario({ scenario: "Every holds over an empty domain and some doesn't" }),
		'set of Meals is ["dinner", "lunch"]',
		"every meal in Meals is {meal} is in Meals",
		'some meal in Meals is matches {meal} with "din*"',
		'not that every meal in Meals is matches {meal} with "din*"',

		scenario({ scenario: "Quantifiers nest" }),
		'set of Hosts is ["api.example.com", "cdn.example.com"]',
		'set of Allowed is ["example.com"]',
		'every host in Hosts is some domain in Allowed is matches {host} with "*{domain}"',

		scenario({ scenario: "Whenever repeats its action while the condition holds" }),
		'ordered set of Count is ["zero", "one", "two"]',
		'set tally as Count to "zero"',
		'whenever variable tally is less than "two", set tally to the value after tally',
		'variable tally is "two"',

		scenario({ scenario: "A negation holds over a refuted statement, and the unknown holds over a statement that is unknown" }),
		"A step that fails is refuted, and a waypoint that ensure proves is unknown where its proof doesn't hold, since a proof that doesn't hold doesn't make its outcome false. Its negation stays unknown.",
		'set course to "soup"',
		'not that variable course is "salad"',
		wayfareHeading("Prepare a course"),
		'waypoint {course} is raw with variable course is "raw"',
		"unknown whether ensure soup is raw",
		"not that not that unknown whether ensure soup is raw",
		"A negation reads a waypoint through its proof alone and doesn't run its wayfare, so it holds where the proof is refuted.",
		'not that "soup" is raw',

		scenario({ scenario: "A statement writes its records at the access level a combinator states" }),
		"Each record the statement writes that doesn't state its level, and that the store doesn't hold, is written at the level stated, within what its type declares and its caller may write, so the combinator doesn't widen a caller's authority.",
		'at access public, set shared to "1"',
		'variable shared is "1"',
		'at access private, set kept to "1"',
		'variable kept is "1"',
	],
};
