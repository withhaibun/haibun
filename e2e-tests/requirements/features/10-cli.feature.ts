import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { testRuns } from "@haibun/cli/waypoints/backgrounds/test-runs.feature.ts";
import { NOTE_CHANGED_STEP, RUN_DEPENDENCIES } from "@haibun/cli/domains/run.js";

const { feature, scenario } = withAction(new Haibun());
const GROUP = '"@haibun/e2e-tests/once"';

export const features: TKirejiExport = {
	"The command line": [
		feature({ feature: "The command line" }),
		`The engine serves every option of haibun-cli (run-cli.ts:339, base-options.ts:19, run-policy.ts:9): a base and its filters, --config, --cwd, --help, --show-steppers, --with-steppers, --statement, --run-policy and HAIBUN_RUN_POLICY, --dry-run, --once and HAIBUN_ONCE, and HAIBUN_KEY, HAIBUN_STAY, HAIBUN_NDJSON, HAIBUN_CONTINUE_AFTER_ERROR, HAIBUN_ENV, HAIBUN_STEP_DELAY, HAIBUN_HOST_ID, HAIBUN_LOG_LEVEL and HAIBUN_HOST_PROJECT_DIR, with a config's extends, options, moduleOptions, env, group, dependsOn and environments (actuality.ts:14). These are essential. run-cli.integration.test.ts and actualities.integration.test.ts hold most of them, and the policy-test and once groups hold the rest.`,

		scenario({ scenario: "A group runs once per state of what it depends on" }),
		"Essential, for --once and an agent's runs. A test run that follows a passed one is refused, since the group's dependencies are unchanged; its refusal names that state and the step that notes a change. Source: actualities.ts:142 and once.feature.ts.",
		`note that the tests in ${GROUP} have changed`,
		testRuns.pass(GROUP, "120"),
		`set refusedRun from not that run all the tests in ${GROUP}`,
		`variable refusedRun.cause is "lifecycle"`,
		`variable refusedRun.state is "${RUN_DEPENDENCIES.unchanged}"`,
		`variable refusedRun.requires.0 is "${RUN_DEPENDENCIES.changed}"`,
		`variable refusedRun.remedy.step is "${NOTE_CHANGED_STEP}"`,

		scenario({ scenario: "A run repeats the features whose reads changed" }),
		"Essential, for --once. A run reads each feature's last trace, so after a change to one feature it runs that feature, and the features that read what it wrote, alone. Source: feature-currency.ts and actualities.ts.",
		`note that "second" in ${GROUP} has changed`,
		`run all the tests in ${GROUP}`,
		"wait until the test run ends within 120 seconds",
		"set examined from examine the test run",
		"variable examined.features is 1",

		scenario({ scenario: "A supervised run's results are EARL assertions in the supervisor's store" }),
		"Essential, for the persisted proof graph (P1). The supervisor writes an assertion of how each feature of a run ended, with the feature as its test case and the config as its subject. Source: run-records.ts and run-assertions.ts.",
		'some Assertion and test some (TestCase and name value "/features/second")',
	],
};
