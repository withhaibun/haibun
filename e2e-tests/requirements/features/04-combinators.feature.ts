import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Combinators and quantifiers": [
		feature({ feature: "Combinators and quantifiers" }),
		`A statement reads as proved, refuted, unknown or a contradiction, Belnap's [four-valued logic](https://plato.stanford.edu/entries/logic-manyvalued/), under the [Open-World Assumption](https://www.w3.org/TR/owl2-primer/): a statement the records don't prove is unknown, not false. Each combinator has one formal reading in any position: \`not that\` holds where its statement is refuted and passes an unknown or a contradiction through, \`unknown whether\` holds where its statement is unknown, \`if … then\` is implication, \`and\` is conjunction, \`or\` is disjunction, and \`some\` and \`every\` quantify over a closed domain.`,

		scenario({ scenario: "Negation, implication and disjunction" }),
		"not that variable neverSet exists",
		'if variable neverSet exists then ends with "not OK"',
		'given present as "yes"',
		"variable neverSet exists or variable present exists",
		"not that not that variable present exists",

		scenario({ scenario: "A line that joins statements has one reading" }),
		"`and` joins statements more tightly than `or` does, and `or` more tightly than `if … then`. `not that` negates the one clause that follows it, up to the next connective. So a line doesn't need a parenthesis, and a line that would read in two ways is refused with both readings.",
		'given starter as "soup"',
		'given main as "pasta"',
		"not that variable dessert exists and variable main exists",
		"variable starter exists and variable dessert exists or variable main exists",
		'if variable main exists and variable dessert exists then ends with "not OK"',
		"A waypoint names a statement that joins others, so another line negates the whole of it by that name.",
		wayfareHeading("Plan a meal"),
		"waypoint A meal has each course with variable starter exists and variable main exists and variable dessert exists",
		"not that A meal has each course",

		scenario({ scenario: "Every holds over an empty domain and some doesn't" }),
		'declare set Meals as "dinner" and "lunch"',
		"every meal in Meals is {meal} is in Meals",
		'some meal in Meals is matches {meal} with "din*"',
		'not that every meal in Meals is matches {meal} with "din*"',

		scenario({ scenario: "Quantifiers nest" }),
		'declare set Hosts as "api.example.com" and "cdn.example.com"',
		'declare set Allowed as "example.com"',
		'every host in Hosts is some domain in Allowed is matches {host} with "*{domain}"',

		scenario({ scenario: "Until runs an action again until the condition joined to it holds" }),
		'declare ordered set Count as "zero" and "one" and "two"',
		'given tally as Count:"zero"',
		wayfareHeading("Count one more"),
		"given tally as the value after tally",
		"waypoint the count goes on",
		'until the count goes on and variable tally is "two" within "5s"',
		'variable tally is "two"',

		scenario({ scenario: "A negation holds over a refuted statement, and the unknown holds over a statement that is unknown" }),
		"A step whose check doesn't hold is refuted, and a waypoint that ensure proves is unknown where its proof doesn't hold, since a proof that doesn't hold doesn't make its outcome false. Its negation stays unknown.",
		'given course as "soup"',
		'not that variable course is "salad"',
		wayfareHeading("Prepare a course"),
		'waypoint {course} is raw with variable course is "raw"',
		"unknown whether ensure soup is raw",
		"not that not that unknown whether ensure soup is raw",
		"A negation reads a waypoint through its proof alone and doesn't run its wayfare, so it holds where the proof is refuted.",
		'not that "soup" is raw',

		scenario({ scenario: "A statement that isn't checked proves nothing, and neither does its negation" }),
		"Only a check that ran and didn't hold refutes a statement. A statement whose variable isn't set, whose argument doesn't read, whose permission its caller doesn't hold or whose step stops short isn't checked, so it is unknown and so is its negation. A mistyped name inside `not that` then stops the feature, where it would otherwise pass a rule that nothing checked. A line that no step reads is refused as the feature loads.",
		'given kitchen as "closed"',
		'not that variable kitchen is "open"',
		'unknown whether variable kitchn is "open"',
		'unknown whether not that variable kitchn is "open"',
		'unknown whether not that "open" is in kitchn',
		'unknown whether not that pause for "soon"',
		'if not that variable kitchen is "open" then unknown whether not that variable kitchn is "open"',

		scenario({ scenario: "A statement writes its records at the access level a combinator states" }),
		"Each record the statement writes that doesn't state its level, and that the store doesn't hold, is written at the level stated, within what its type declares and its caller may write, so the combinator doesn't widen a caller's authority.",
		`at access ${Access.unrestricted}, given shared as "1"`,
		'variable shared is "1"',
		`at access ${Access.confidential}, given kept as "1"`,
		'variable kept is "1"',
	],
};
