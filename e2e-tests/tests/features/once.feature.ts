import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import TestRunnerStepper from "@haibun/cli/test-runner-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { testRuns } from "@haibun/cli/waypoints/backgrounds/test-runs.feature.ts";
import { NOTE_CHANGED_STEP, RUN_DEPENDENCIES } from "@haibun/cli/domains/run.js";

const { noteEverythingChanged } = withAction(new TestRunnerStepper());
const { notThat } = withAction(new LogicStepper());
const { feature, scenario } = withAction(new Haibun());
const { setFromStatement, is } = withAction(new VariablesStepper());

const GROUP = '"@haibun/e2e-tests/once"';
const RUN_ALL = `run all the tests in ${GROUP}`;
const PASS = testRuns.pass(GROUP, '"120s"');

export const features: TKirejiExport = {
	"A group of features runs once per state of what it depends on": [
		feature({ feature: "A group of features runs once per state of what it depends on" }),

		"A run of features is verified against the content of its dependencies. The dependencies include the directory that holds the features and the module of every stepper their configuration names. A group that passed doesn't run again against unchanged dependencies while its outcome is recorded. A run over unchanged dependencies would repeat the last run's outcome. Noting that the group has changed deletes the recorded outcome. The next run of the group starts without a change to a dependency.",

		scenario({ scenario: "A run of a group passes and records what it passed against" }),
		"The first step deletes any outcome recorded for the group, so each run of this scenario starts from the same state.",
		noteEverythingChanged({ where: GROUP }),
		PASS,

		scenario({ scenario: "A second run against the same state is refused" }),
		"The group's features and what each read haven't changed since the group passed. Each feature holds as it was, so the step that starts a run fails without starting one.",
		setFromStatement({ what: "secondRun", statement: notThat({ statements: RUN_ALL }) }),
		is({ what: "secondRun.cause", value: '"lifecycle"' }),
		is({ what: "secondRun.state", value: `"${RUN_DEPENDENCIES.unchanged}"` }),
		is({ what: "secondRun.requires.0", value: `"${RUN_DEPENDENCIES.changed}"` }),
		is({ what: "secondRun.remedy.step", value: `"${NOTE_CHANGED_STEP}"` }),

		scenario({ scenario: "Noting that the group changed lets it run again" }),
		noteEverythingChanged({ where: GROUP }),
		PASS,
	],
};
