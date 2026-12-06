import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import { DOMAIN_STRING } from "@haibun/core/lib/domains/domains.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import { PANES, SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { readTerm } from "@haibun/shu/test/step-ui.js";
import { views } from "@haibun/shu/waypoints/backgrounds/views.feature.ts";

const wp = new WebPlaywright();
const { gotoPage } = withAction(wp);
const { serveShuApp } = withAction(new ShuStepper());
const { setAs } = withAction(new VariablesStepper());
const { feature, scenario } = withAction(new Haibun());

const host = configuredServiceHost();
const REPORT = "/tmp/haibun-shu-report.html";
const reportedEvents = Array.from({ length: 8 }, (_, i) => setAs({ what: `reportedEvent${i}`, domain: DOMAIN_STRING, value: `"r${i}"` }));

export const features: TKirejiExport = {
	"Reading a report of this actuality": [
		feature({ feature: "Reading a report of this actuality" }),

		scenario({ scenario: "A report carries its actuality, and a page without a site reads it" }),

		"A report is this page with the actuality it reports carried inside it: the graph the actuality wrote, which is the actuality, and the site's declarations. Opened from a file, without a site to read, the monitor shows the actuality's rows because it reads them the way it reads any actuality.",
		serveShuApp({ path: '"/spa"' }),
		'webserver is listening for "reading a report of this actuality"',
		gotoPage({ name: `"${host}/spa"` }),
		"show monitor",
		`wait for ${T["monitor-log-stream"]}`,
		"show client cache",
		`wait for ${T["client-cache-view"]}`,
		...reportedEvents,
		views.showsRowContaining(PANES.MONITOR, '"reportedEvent7"'),
		`saves shu to "${REPORT}"`,

		"The same page, opened as a file: a site doesn't serve any of its requests, and actuality is still there to read. The views it had open come back with it, and what the page carries is what they read.",
		gotoPage({ name: `"file://${REPORT}"` }),
		`wait for ${T["monitor-log-stream"]}`,
		views.showsRowContaining(PANES.MONITOR, '"reportedEvent7"'),
		`wait for ${T["client-cache-view"]}`,
		`set reportCache to ${readTerm(T["client-cache-view"])}.text`,
		'matches reportCache with "*Actualities held*"',
	],
};
