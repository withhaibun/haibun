import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import { SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { CLIENT_CACHE_SECTION } from "@haibun/shu/domains/elements.js";
import { cacheSectionOpen, namedTarget, readTerm } from "@haibun/shu/test/step-ui.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const wp = new WebPlaywright();
const { click, gotoPage } = withAction(wp);
const { serveShuApp } = withAction(new ShuStepper());
const { feature, scenario } = withAction(new Haibun());

const host = configuredServiceHost();
const SOURCE_LOADED = "source-loaded";

export const features: TKirejiExport = {
	"Reading an actuality this device holds": [
		feature({ feature: "Reading an actuality this device holds" }),

		scenario({ scenario: "The actualities this device holds are listed, and an earlier one can be read" }),

		"This is a second actuality on the same reader's profile, so this device holds the records of the earlier actuality beside the ones being written now. The client cache view lists both actualities, names each by the features it ran, and marks which the page is reading.",
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "reading an actuality this device holds"',
		gotoPage({ name: `"${host}/spa"` }),
		'show view "Monitor"',
		`wait for ${T["monitor-log-stream"]}`,
		'show view "Client cache"',
		`wait for ${T["client-cache-view"]}`,
		"The section of the actualities this device holds is open, as the reader left it in the actuality before.",
		...cacheSectionOpen(CLIENT_CACHE_SECTION.held),
		"The device is read after the view opens, so the list is waited for by the control that exists only once an earlier actuality is held, rather than read the moment the view attaches.",
		`wait for ${T["client-cache-read-earlier"]}`,
		`given cachedActualities as ${readTerm(T["client-cache-view"])}.text`,
		'matches cachedActualities with "*An actuality to come back to*"',
		`given readingNow as ${readTerm(T["client-cache-reading"])}.text`,
		'matches readingNow with "*Reading an actuality this device holds*"',

		"Reading the actuality before it makes every view of actuality read that one instead, from its newest feature. It is not the actuality this site is recording, so its rows come from the records this device holds, and the monitor shows them.",
		click({ target: T["client-cache-read-earlier"] }),
		`given readingEarlier as ${readTerm(T["client-cache-reading"])}.text`,
		'matches readingEarlier with "*An actuality to come back to*"',
		`wait for ${T["monitor-log-stream"]}`,

		"An actuality that a site isn't recording is finished, and reading it doesn't wait on a site. What can be read of it is what this device holds, and its source states that it has read it.",
		namedTarget(SOURCE_LOADED, T["client-cache-source"]("info-loaded")),
		`wait for ${SOURCE_LOADED}`,

		scenario({ scenario: "The time control returns the views to the actuality being recorded" }),

		"A reader who chose an earlier actuality returns to the actuality being recorded through the page's time control. Its control for now releases the moment they picked and the actuality they chose, so every view reads the actuality this site is recording again.",
		click({ target: T["time-offset"] }),
		click({ target: T["playback-live"] }),
		`given readingAgain as ${readTerm(T["client-cache-reading"])}.text`,
		'matches readingAgain with "*Reading an actuality this device holds*"',
	],
};
