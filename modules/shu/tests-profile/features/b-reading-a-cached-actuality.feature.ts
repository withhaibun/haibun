import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { movedPort } from "@haibun/core/lib/held-module-options.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import { SHU_TEST_IDS } from "@haibun/shu/domains/test-ids.js";
import { CLIENT_CACHE_SECTION } from "@haibun/shu/domains/elements.js";
import { cacheSectionOpen, registerTestIds } from "@haibun/shu/test/step-ui.js";

const wp = new WebPlaywright();
const { click, gotoPage } = withAction(wp);
const { serveShuApp } = withAction(new ShuStepper());
const { setAs } = withAction(new VariablesStepper());
const { feature, scenario } = withAction(new Haibun());

const host = localOrigin(movedPort(8241));
const IDS = SHU_TEST_IDS;
const SOURCE_LOADED = `${SHU_TEST_IDS.CLIENT_CACHE.SOURCE}info-loaded`;
const testIdSetup = registerTestIds(IDS);

export const features: TKirejiExport = {
	"Reading an actuality this device holds": [
		feature({ feature: "Reading an actuality this device holds" }),
		...testIdSetup,

		scenario({ scenario: "The actualities this device holds are listed, and an earlier one can be read" }),

		"This is a second actuality on the same reader's profile, so this device holds the records of the earlier actuality beside the ones being written now. The client cache view lists both actualities, names each by the features it ran, and marks which the page is reading.",
		serveShuApp({ path: '"/spa"' }),
		'webserver is listening for "reading an actuality this device holds"',
		gotoPage({ name: `"${host}/spa"` }),
		"show monitor",
		`wait for ${IDS.MONITOR.LOG_STREAM}`,
		"show client cache",
		`wait for ${IDS.CLIENT_CACHE.ROOT}`,
		"The section of the actualities this device holds is open, as the reader left it in the actuality before.",
		...cacheSectionOpen(CLIENT_CACHE_SECTION.held),
		"The device is read after the view opens, so the list is waited for by the control that exists only once an earlier actuality is held, rather than read the moment the view attaches.",
		`wait for ${IDS.CLIENT_CACHE.READ_EARLIER}`,
		`set cachedActualities to ${IDS.CLIENT_CACHE.ROOT}.text`,
		'matches cachedActualities with "*An actuality to come back to*"',
		`set readingNow to ${IDS.CLIENT_CACHE.READING}.text`,
		'matches readingNow with "*Reading an actuality this device holds*"',

		"Reading the actuality before it makes every view of actuality read that one instead, from its newest feature. It is not the actuality this site is recording, so its rows come from the records this device holds, and the monitor shows them.",
		click({ target: IDS.CLIENT_CACHE.READ_EARLIER }),
		`set readingEarlier to ${IDS.CLIENT_CACHE.READING}.text`,
		'matches readingEarlier with "*An actuality to come back to*"',
		`wait for ${IDS.MONITOR.LOG_STREAM}`,

		"An actuality that a site isn't recording is finished, and reading it doesn't wait on a site. What can be read of it is what this device holds, and its source states that it has read it.",
		setAs({ what: SOURCE_LOADED, domain: "page-test-id", value: `"${SOURCE_LOADED}"` }),
		`wait for ${SOURCE_LOADED}`,

		scenario({ scenario: "The time control returns the views to the actuality being recorded" }),

		"A reader who chose an earlier actuality returns to the actuality being recorded through the page's time control. Its control for now releases the moment they picked and the actuality they chose, so every view reads the actuality this site is recording again.",
		click({ target: IDS.APP.TIME_OFFSET }),
		click({ target: IDS.PLAYBACK.LIVE }),
		`set readingAgain to ${IDS.CLIENT_CACHE.READING}.text`,
		'matches readingAgain with "*Reading an actuality this device holds*"',
	],
};
