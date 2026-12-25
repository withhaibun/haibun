import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Combined statements": [
		feature({ feature: "Combined statements" }),
		`Statements combine in plain English. A scenario's steps run in order, and a step that fails ends the scenario, so the steps of a scenario hold together. \`and\` joins statements that each hold, \`or\` joins statements of which one holds, and a named Wayfare combines the statements its waypoint ensures. Each line names its subjects, and a line doesn't refer to a subject another line named.
		A proof renders as its statements in proof order: the statements that support the goal first, and the goal last. The verdict of each statement is in its record.`,

		scenario({ scenario: "The steps of a scenario hold together in order" }),
		'given dinner as "cooked"',
		'given lunch as "cooked"',
		'variable dinner is "cooked"',
		'variable lunch is "cooked"',

		scenario({ scenario: "A named Wayfare combines the statements its waypoint ensures" }),
		wayfareHeading("Serve dinner"),
		'given served as "yes"',
		'given plated as "yes"',
		'waypoint Dinner is served with variable served is "yes"',
		"ensure Dinner is served",
		'variable plated is "yes"',

		scenario({ scenario: "Coordination with and joins statements" }),
		"`and` holds where each statement it joins holds. Where the statements differ by a member of a closed domain alone, a universal joins them.",
		'declare set Platters as "soup" and "bread"',
		'given soup as "cooked"',
		'given bread as "cooked"',
		'variable soup is "cooked" and variable bread is "cooked"',
		'every course in Platters is variable {course} is "cooked"',

		scenario({ scenario: "Coordination with or holds where one statement holds" }),
		'given supper as "cooked"',
		'variable breakfast is "cooked" or variable supper is "cooked"',

		scenario({ scenario: "A waypoint states a rule for each value of a closed domain" }),
		'declare set Dishes as "stew" and "salad"',
		'given stew as "cooked"',
		'given salad as "raw"',
		wayfareHeading("Cooked dishes are edible"),
		'waypoint {dish: Dishes} is edible with variable {dish} is "cooked"',
		'"stew" is edible',
		'not that "salad" is edible',

		scenario({ scenario: "A proof renders as its statements in proof order, the goal last" }),
		"The verdict is the proof's, and each statement's is in its record.",
		'given dessert as "cooked"',
		"show var dessert",
		'given proof as resolve "var-snapshot"',
		'variable proof.statements.0 is "show var dessert"',
		'variable proof.statements.1 is "resolve \\"var-snapshot\\""',
		'variable proof.verdict is "proved"',
	],
};
