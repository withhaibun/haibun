import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import InstanceStepper from "@haibun/cli/instance-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { NAMES_POLICY_SCHEMA } from "@haibun/cli/pipelines/run-command.js";

const { startRun, runEnded } = withAction(new InstanceStepper());
const { setFromStatement, is, matches } = withAction(new VariablesStepper());
const { feature, scenario, until } = withAction(new Haibun());

/** The configs of the refused runs, each a package's export. */
const REFUSALS = "@haibun/e2e-tests/policy-refusals";
/** The config of the policy features that doesn't name a policy's schema. */
const WITHOUT_POLICY = "@haibun/e2e-tests/policy-test/config-no-policy.json";

/** A run of `where` ends, and its output states `refusal`. */
const ended = (run: string, where: string, refusal: string) => [
	startRun({ where: `"${where}"`, filter: '""', from: '"."', port: "0", run: `"${run}"`, hostId: "0" }),
	setFromStatement({ what: run, statement: until({ statements: runEnded({ run: `"${run}"`, cursor: "0" }), duration: "60s" }) }),
	matches({ value: `${run}.output`, pattern: `"*${refusal}*"` }),
];
/** A run of `where` refuses to start its features: it exits with code 1, and its output states `refusal`. */
const refused = (run: string, where: string, refusal: string) => [...ended(run, where, refusal), is({ what: `${run}.exitCode`, value: "1" })];

export const features: TKirejiExport = {
	"A run refuses a run policy its config doesn't allow": [
		feature({ feature: "A run refuses a run policy its config doesn't allow" }),

		"A run policy names a place and the access each folder of features has there. A config names the schema the policy satisfies, and its parameters for each place. A run refuses a policy before its features where the policy doesn't satisfy the schema or the config doesn't name one, and its features fail without a policy where they read the parameters a place gives them.",

		scenario({ scenario: "A policy that writes to a place whose schema allows only reads" }),
		...refused("writesToProd", `${REFUSALS}/writes-to-prod`, "Run policy validation failed"),

		scenario({ scenario: "A policy whose config doesn't name a schema" }),
		...refused("withoutSchema", `${REFUSALS}/without-schema`, NAMES_POLICY_SCHEMA),

		scenario({ scenario: "The policy features without a policy" }),
		...ended("withoutPolicy", WITHOUT_POLICY, "the variable THIS_PLACE isn't set"),
		is({ what: "withoutPolicy.actuality", value: '"failed"' }),
	],
	"A run refuses waypoints that apply each other": [
		feature({ feature: "A run refuses waypoints that apply each other" }),

		"A waypoint whose proof or wayfare applies itself again, directly or through other waypoints, states a cycle. Proving it would apply it below itself without end, so a run refuses the rules that state one before its features, naming each waypoint of the cycle and where it is stated. The refusal's remedy opens the source link of the first waypoint's declaration, by its package, its path from the top of its repository and its line.",

		scenario({ scenario: "Two waypoints whose proofs apply each other" }),
		...refused(
			"ring",
			`${REFUSALS}/waypoint-cycle`,
			'\\"The ring is closed\\" (*ring.feature:6) applies \\"The link is made\\" (*ring.feature:7) applies \\"The ring is closed\\"',
		),
		matches({ value: "ring.output", pattern: '"*open the declaration @haibun/e2e-tests:e2e-tests/policy-refusals/waypoint-cycle/features/ring.feature#L6 at *"' }),
	],
	"A run refuses a statement nested in another that doesn't resolve": [
		feature({ feature: "A run refuses a statement nested in another that doesn't resolve" }),

		"Feature load parses each line to its statement, and each statement a line holds, at any depth, through the same steps. A run refuses a feature whose nested statement doesn't resolve to one step before its first step, naming the line's source and each statement that holds it.",

		scenario({ scenario: "A negation of a negation of a line that doesn't match a step" }),
		...refused("mistyped", `${REFUSALS}/mistyped-statement`, "mistyped.feature:6: statement 'not that sett greeting' doesn't resolve: statement 'sett greeting' doesn't resolve"),
	],
};
