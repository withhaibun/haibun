import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import InstanceStepper from "@haibun/cli/instance-stepper.js";
import TestRunnerStepper from "@haibun/cli/test-runner-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { SHU_TARGETS } from "@haibun/shu/domains/concern-targets.js";
import { NO_COMPONENT, unreadFaultSaid } from "@haibun/web-playwright/pipelines/page-faults.js";
import { LEVEL_STATUS } from "@haibun/core/lib/actuality/domains/level-status.js";
import { REFUSAL_CAUSE } from "../../page-faults/backgrounds/refused-page.feature.ts";

const { startRun, runEnded } = withAction(new InstanceStepper());
const { noteSourceChanged } = withAction(new TestRunnerStepper());
const { setFromStatement, is, matches } = withAction(new VariablesStepper());
const { feature, scenario, until } = withAction(new Haibun());

/** The config whose features open a page that states a refusal's cause. */
const PAGES = '"@haibun/e2e-tests/page-faults"';
/** The failure of the line after which the refused page stays and no line read its cause, after any line. */
const UNREAD = unreadFaultSaid({ cause: REFUSAL_CAUSE, component: NO_COMPONENT, after: "*", target: SHU_TARGETS["refusal-cause"] }).replaceAll('"', '\\"');

/** A run of the features of `PAGES` that `filter` names, from a note that they changed to its end. */
const ran = (run: string, filter: string) => [
	noteSourceChanged({ filter: `"${filter}"`, where: PAGES }),
	startRun({ where: PAGES, filter: `"${filter}"`, from: PAGES, port: "0", run: `"${run}"`, hostId: "0" }),
	setFromStatement({ what: run, statement: until({ statements: runEnded({ run: `"${run}"`, cursor: "0" }), duration: "120s" }) }),
];

export const features: TKirejiExport = {
	"A fault a page draws fails the line that leaves it unread": [
		feature({ feature: "A fault a page draws fails the line that leaves it unread" }),
		"A module declares the targets that state a fault, such as shu's refusal-cause. After each line, the page's faults are read. A fault no line reads fails the line after which it leaves the page, or the feature's last line where it stays, so a feature can't pass over a refusal it never looked at. Each run below opens a page that states a refusal's cause.",

		scenario({ scenario: "A feature that never reads the refusal fails" }),
		...ran("leavesTheRefusal", "leaves-the-refusal"),
		is({ what: "leavesTheRefusal.actuality", value: `"${LEVEL_STATUS.failed}"` }),
		matches({ value: "leavesTheRefusal.output", pattern: `"*${UNREAD}*"` }),

		scenario({ scenario: "A feature that reads the refusal passes" }),
		"A line that waits for the refusal's cause reads it, and the same page passes.",
		...ran("readsTheRefusal", "reads-the-refusal"),
		is({ what: "readsTheRefusal.actuality", value: `"${LEVEL_STATUS.completed}"` }),
	],
};
