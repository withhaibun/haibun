import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { testRuns } from "@haibun/cli/waypoints/backgrounds/test-runs.feature.ts";
import { NOTE_CHANGED_STEP, RUN_DEPENDENCIES } from "@haibun/cli/domains/run.js";

const { feature, scenario } = withAction(new Haibun());
const GROUP = '"@haibun/e2e-tests/once"';

export const features: TKirejiExport = {
	"The command line": [
		feature({ feature: "The command line" }),
		`The engine serves every option of haibun-cli: a base and its filters, --config, --cwd, --help, --show-steppers, --with-steppers, --statement, --run-policy and HAIBUN_RUN_POLICY, --dry-run, --once and HAIBUN_ONCE, and HAIBUN_KEY, HAIBUN_STAY, HAIBUN_NDJSON, HAIBUN_CONTINUE_AFTER_ERROR, HAIBUN_ENV, HAIBUN_STEP_DELAY, HAIBUN_HOST_ID, HAIBUN_LOG_LEVEL and HAIBUN_HOST_PROJECT_DIR, with a config's extends, options, moduleOptions, env, group, dependsOn and environments.`,

		scenario({ scenario: "A group runs once per state of what it depends on" }),
		"A test run that follows a passed one is refused, since the group's dependencies are unchanged; its refusal names that state and the step that notes a change.",
		`note that the tests in ${GROUP} have changed`,
		testRuns.pass(GROUP, '"120s"'),
		`given refusedRun as unknown whether run all the tests in ${GROUP}`,
		`variable refusedRun.cause is "lifecycle"`,
		`variable refusedRun.state is "${RUN_DEPENDENCIES.unchanged}"`,
		`variable refusedRun.requires.0 is "${RUN_DEPENDENCIES.changed}"`,
		`variable refusedRun.remedy.step is "${NOTE_CHANGED_STEP}"`,

		scenario({ scenario: "A run repeats the features whose reads changed" }),
		"A run reads each feature's last trace, so after a change to one feature it runs that feature, and the features that read what it wrote, alone.",
		`note that the tests in ${GROUP} matching "second" have changed`,
		`run all the tests in ${GROUP}`,
		'until the test run has passed within "120s"',
		"given examined as examine the test run",
		"variable examined.features is 1",

		scenario({ scenario: "A supervised run's results are EARL assertions in the supervisor's store" }),
		"The supervisor writes an assertion of how each feature of a run ended, with the feature as its test case and the config as its subject, as the [W3C EARL 1.0 Guide](https://www.w3.org/TR/EARL10-Guide/) states an assertion.",
		'some Assertion and test some (TestCase and name value "/features/second")',
	],
};
