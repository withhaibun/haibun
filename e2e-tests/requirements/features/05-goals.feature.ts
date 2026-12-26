import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Goals over producer rules": [
		feature({ feature: "Goals over producer rules" }),
		`A step that produces a domain is a producer rule. Resolving a goal proves a fact of its domain over those rules in the logic engine and returns the plan, ensuring it calls the plan and holds only once the fact is proved, the postcondition of [Design by Contract](https://www.eiffel.com/values/design-by-contract/introduction/), and a plan calls one of its steps at a time with the values a person supplies. A composite domain decomposes into its fields within the depth limit and the ancestor check, without an option or a depth of its own.`,

		scenario({ scenario: "Resolving a goal returns a plan from the producers" }),
		'given plan as resolve "var-snapshot"',
		'variable plan.verdict is "unknown"',
		"The goal stays unknown, since its plan takes a value from the caller: the refusal is the ensuring step's own failure, and its remedy is the step that begins a plan, which the scenario below calls with the value.",
		'given refusedEnsure as unknown whether ensure "var-snapshot"',
		'variable refusedEnsure.cause is "failed"',

		scenario({ scenario: "A plan calls one of its steps at a time with what a person supplies" }),
		'given supplied as "a value"',
		'given planned as plan "var-snapshot"',
		'variable planned.status is "running"',
		'variable planned.next is "VariablesStepper-showVar"',
		'variable planned.needs.0 is "what"',
		'given advanced as advance plan `planned.plan` with {"what": "supplied"}',
		'variable advanced.status is "ended"',
		"variable advanced.factIds.length is 1",

		scenario({ scenario: "A produced fact satisfies the goal" }),
		'given produced as "a value"',
		"show var produced",
		'given again as resolve "var-snapshot"',
		'variable again.verdict is "proved"',
		'variable again.statements.1 is "resolve \\"var-snapshot\\""',
		"Ensuring a proved goal returns its proof without a call.",
		'given ensured as ensure "var-snapshot"',
		'variable ensured.verdict is "proved"',

		scenario({ scenario: "The chain of producers doesn't hold a blocking finding" }),
		"The unification carries the chain's lint findings.",
		"given offered as show unification",
		"variable offered.findings exists",

		scenario({ scenario: "A window of time resolves the goals over the facts written in it" }),
		"A graph query takes a window of time, and the unification takes the same one, so a goal reached this week isn't reached in a window that ended before.",
		`given earlier as show unification in window ${JSON.stringify('{"by":"written","basis":"generated","to":"2020-01-01T00:00:00Z"}')}`,
		"variable earlier.satisfiedDomains.length is 0",
		`given since as show unification in window ${JSON.stringify('{"by":"written","basis":"generated","from":"2020-01-01T00:00:00Z"}')}`,
		"not that variable since.satisfiedDomains.length is 0",

		scenario({ scenario: "A goal's proof is a set of records" }),
		'given proof as show derivation of resolve "var-snapshot"',
		"variable proof.frames exists",
	],
};
