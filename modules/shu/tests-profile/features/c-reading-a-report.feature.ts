import { resolve } from "node:path";
import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import { PANES, SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { views } from "@haibun/shu/waypoints/backgrounds/views.feature.ts";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const wp = new WebPlaywright();
const { gotoPage } = withAction(wp);
const { serveShuApp } = withAction(new ShuStepper());
const { given } = withAction(new VariablesStepper());
const { feature, scenario } = withAction(new Haibun());

const host = configuredServiceHost();
const REPORT = resolve("capture/haibun-shu-report.html");
const reportedEvents = Array.from({ length: 8 }, (_, i) => given({ what: `reportedEvent${i}`, value: `"r${i}"` }));

export const features: TKirejiExport = {
	"Reading a report of this actuality": [
		feature({ feature: "Reading a report of this actuality" }),

		scenario({ scenario: "A report carries its actuality" }),

		"A report is this page with the actuality it reports carried inside it: the graph the actuality wrote, which is the actuality, and the site's declarations. A person opens it from its file, where the views that were open show what it carries and ask no site for anything ([a report opened from its file](../../src/polymorphic-report.integration.test.ts)). A step opens no file of the host, so this feature saves the report and doesn't open it.",
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "reading a report of this actuality"',
		gotoPage({ name: `"${host}/spa"` }),
		'show view "Monitor"',
		`wait for ${T["monitor-log-stream"]}`,
		'show view "Client cache"',
		`wait for ${T["client-cache-view"]}`,
		...reportedEvents,
		views.showsRowContaining(PANES.MONITOR, '"reportedEvent7"'),
		`saves shu to "${REPORT}"`,
	],
};
