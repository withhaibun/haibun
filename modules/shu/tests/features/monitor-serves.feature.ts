import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { requiredModuleOption } from "@haibun/core/lib/held-module-options.js";
import { MONITOR_PATH } from "@haibun/shu/monitor-stepper.js";
import { SHU_TARGETS } from "@haibun/shu/domains/concern-targets.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const { gotoPage } = withAction(new WebPlaywright());
const { feature, scenario } = withAction(new Haibun());

/** The port the monitor serves on, which this feature opens. */
const MONITOR = `${localOrigin(Number(requiredModuleOption("HAIBUN_O_MONITORSTEPPER_PORT")))}${MONITOR_PATH}`;

export const features: TKirejiExport = {
	"The monitor serves shu on a port of its own": [
		feature({ feature: "The monitor serves shu on a port of its own" }),

		scenario({ scenario: "A reader opens the monitor's address" }),
		"A monitor that is given a port serves shu for the features being run, on a server of its own, so a feature doesn't serve shu to be read. A reader who opens the monitor's address without naming a view is shown the monitor, beside the list of the actualities this device holds.",
		everyCallerMay(EVERY_ACTION),
		gotoPage({ name: `"${MONITOR}"` }),
		`wait for ${SHU_TARGETS["monitor-log-stream"]}`,
		`wait for ${SHU_TARGETS["client-cache-view"]}`,
	],
};
