import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import { SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { CLIENT_CACHE_SECTION } from "@haibun/shu/domains/elements.js";
import { openCacheSection } from "@haibun/shu/test/step-ui.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const wp = new WebPlaywright();
const { gotoPage } = withAction(wp);
const { serveShuApp } = withAction(new ShuStepper());
const { given } = withAction(new VariablesStepper());
const { feature, scenario } = withAction(new Haibun());

const host = configuredServiceHost();
const earlierEvents = Array.from({ length: 6 }, (_, i) => given({ what: `earlierEvent${i}`, value: `"e${i}"` }));

export const features: TKirejiExport = {
	"An actuality to come back to": [
		feature({ feature: "An actuality to come back to" }),

		scenario({ scenario: "A reader opens actuality while it is happening" }),

		"A reader's browser keeps one profile across the actualities it watches, which is what makes a finished actuality readable later. This feature is the whole of an actuality of its own, and it is the one they will come back to: the page reads it while it happens, and what a page reads it holds, so this device holds its records. The group's other features are a second actuality on the same profile.",
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "an actuality to come back to"',
		gotoPage({ name: `"${host}/spa"` }),
		'show view "Monitor"',
		`wait for ${T["monitor-log-stream"]}`,
		...earlierEvents,
		`wait for ${T["scrollbar-cursor"]}`,

		"What the page read of this actuality is written to the device after the read, so the actuality ends only once the device lists it among the actualities it holds. An actuality that ended earlier wouldn't leave its records on the device. The feature waits for the list of actualities the device holds.",
		'show view "Client cache"',
		`wait for ${T["client-cache-view"]}`,
		`wait for ${T["client-cache-held"]}`,
		"The reader opens the section of the actualities this device holds, and it stays open for this address, so the group's later actualities find it open.",
		...openCacheSection(CLIENT_CACHE_SECTION.held),
	],
};
