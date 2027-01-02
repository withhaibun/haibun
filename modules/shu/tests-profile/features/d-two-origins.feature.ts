import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import { SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { CLIENT_CACHE_SECTION } from "@haibun/shu/domains/elements.js";
import { cacheSectionOpen, openCacheSection, readTerm } from "@haibun/shu/test/step-ui.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const wp = new WebPlaywright();
const { gotoPage } = withAction(wp);
const { serveShuApp } = withAction(new ShuStepper());
const { feature, scenario } = withAction(new Haibun());

const firstAddress = configuredServiceHost();
const otherAddress = Object.assign(new URL(firstAddress), { hostname: "127.0.0.1" }).origin;

export const features: TKirejiExport = {
	"What a reader holds is held per address": [
		feature({ feature: "What a reader holds is held per address" }),

		scenario({ scenario: "A reader at one address holds the actualities they read there" }),

		"What a reader holds of an actuality is held by their browser under the address they read it at, and a browser keeps one reader's storage apart from another's by that address. This is what keeps two readers of two deployments from seeing each other's actualities, and it is the browser that does it rather than anything written here.",
		"This actuality and the one before it were both read at the same address on this profile, so the cache view there lists the earlier one by what it ran.",
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "what a reader holds is held per address"',
		gotoPage({ name: `"${firstAddress}/spa"` }),
		'show view "Client cache"',
		`wait for ${T["client-cache-view"]}`,
		"The device is read after the view opens, so the row of the actuality being read is what shows the list is there to be read.",
		...cacheSectionOpen(CLIENT_CACHE_SECTION.held),
		`wait for ${T["client-cache-held"]}`,
		`given atFirstAddress as ${readTerm(T["client-cache-view"])}.text`,
		'matches atFirstAddress with "*An actuality to come back to*"',

		scenario({ scenario: "The same server at another of its addresses doesn't hold them" }),

		"The same server, reached at another of its own addresses, is another address to the browser: what was read at the first is not there to be read. The reader is not shown an earlier actuality, because they haven't read one on this address. The test didn't move or hide anything to arrange that.",
		gotoPage({ name: `"${otherAddress}/spa"` }),
		'show view "Monitor"',
		`wait for ${T["monitor-log-stream"]}`,
		'show view "Client cache"',
		`wait for ${T["client-cache-view"]}`,
		"What a reader opened at the first address is not open here either, so the reader opens the section of the actualities this device holds.",
		...openCacheSection(CLIENT_CACHE_SECTION.held),
		`given atOtherAddress as ${readTerm(T["client-cache-view"])}.text`,
		"The reader is reading here, and holds this actuality: what is absent is the earlier one, not the view.",
		'matches atOtherAddress with "*What a reader holds is held per address*"',
		'not that matches atOtherAddress with "*An actuality to come back to*"',
	],
};
