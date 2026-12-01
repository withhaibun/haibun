import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { movedPort } from "@haibun/core/lib/held-module-options.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import { PANES, SHU_TEST_IDS } from "@haibun/shu/domains/test-ids.js";
import { registerTestIds } from "@haibun/shu/test/step-ui.js";
import { views } from "@haibun/shu/waypoints/backgrounds/views.feature.ts";

const wp = new WebPlaywright();
const { gotoPage } = withAction(wp);
const { serveShuApp } = withAction(new ShuStepper());
const { setAs } = withAction(new VariablesStepper());
const { feature, scenario } = withAction(new Haibun());

const host = localOrigin(movedPort(8241));
const IDS = SHU_TEST_IDS;
const REPORT = "/tmp/haibun-shu-report.html";
const testIdSetup = registerTestIds(IDS, PANES);
const reportedEvents = Array.from({ length: 8 }, (_, i) => setAs({ what: `reportedEvent${i}`, domain: "page-test-id", value: `"r${i}"` }));

export const features: TKirejiExport = {
	"Reading a report of this actuality": [
		feature({ feature: "Reading a report of this actuality" }),
		...testIdSetup,

		scenario({ scenario: "A report carries its actuality, and a page without a site reads it" }),

		"A report is this page with the actuality it reports carried inside it: the graph the actuality wrote, which is the actuality, and the site's declarations. Opened from a file, without a site to read, the monitor shows the actuality's rows because it reads them the way it reads any actuality.",
		serveShuApp({ path: '"/spa"' }),
		'webserver is listening for "reading a report of this actuality"',
		gotoPage({ name: `"${host}/spa"` }),
		"show monitor",
		`wait for ${IDS.MONITOR.LOG_STREAM}`,
		"show client cache",
		`wait for ${IDS.CLIENT_CACHE.ROOT}`,
		...reportedEvents,
		views.showsRowContaining(PANES.MONITOR, '"reportedEvent7"'),
		`saves shu to "${REPORT}"`,

		"The same page, opened as a file: a site doesn't serve any of its requests, and actuality is still there to read. The views it had open come back with it, and what the page carries is what they read.",
		gotoPage({ name: `"file://${REPORT}"` }),
		`wait for ${IDS.MONITOR.LOG_STREAM}`,
		views.showsRowContaining(PANES.MONITOR, '"reportedEvent7"'),
		`wait for ${IDS.CLIENT_CACHE.ROOT}`,
		`set reportCache to ${IDS.CLIENT_CACHE.ROOT}.text`,
		'matches reportCache with "*Actualities held*"',
	],
};
