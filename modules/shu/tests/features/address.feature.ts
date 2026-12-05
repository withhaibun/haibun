import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { SHU_TEST_IDS } from "@haibun/shu/domains/test-ids.js";
import { typeNotHeldCause } from "@haibun/shu/page/derivations/view-query.js";
import { holdsText, registerTestIds } from "@haibun/shu/test/step-ui.js";
import { captures } from "@haibun/shu/waypoints/backgrounds/capture.feature.ts";

const wp = new WebPlaywright();
const { serveShuApp } = withAction(new ShuStepper());
const { gotoPage, click } = withAction(wp);
const { setAs } = withAction(new VariablesStepper());
const { feature, scenario } = withAction(new Haibun());

const host = configuredServiceHost();
const NOT_HELD = "Nonesuch";
/** The link to the query of the step records, which the refusal offers. */
const HELD_STEPS = `${SHU_TEST_IDS.QUERY.HELD_TYPE}-${SEQ_PATH_LABEL}`;

const testIdSetup = registerTestIds(SHU_TEST_IDS);

export const features: TKirejiExport = {
	"An address names a type": [
		feature({ feature: "An address outlives the actuality it was made in" }),

		...testIdSetup,

		scenario({ scenario: "Setup" }),
		serveShuApp({ path: '"/spa"' }),
		'webserver is listening for "address-test"',
		'exactly 1, whose "path" matches "/spa", show shu apps',

		scenario({ scenario: "An address names a type actuality doesn't hold" }),
		"An address can name a type that an earlier actuality held and this actuality doesn't. The page keeps the address, and its refusal states that actuality doesn't hold the type and links the query of each type actuality holds, since every caller here holds a read. Following the link of the step records opens their query.",
		gotoPage({ name: `"${host}/spa#?label=${NOT_HELD}"` }),
		setAs({ what: SHU_TEST_IDS.REFUSAL.CAUSE, domain: "page-test-id", value: `"${SHU_TEST_IDS.REFUSAL.CAUSE}"` }),
		holdsText(SHU_TEST_IDS.REFUSAL.CAUSE, typeNotHeldCause(NOT_HELD)),
		setAs({ what: HELD_STEPS, domain: "page-test-id", value: `"${HELD_STEPS}"` }),
		click({ target: HELD_STEPS }),
		`matches BrowserPage:0.uri with "*label=${SEQ_PATH_LABEL}*"`,

		scenario({ scenario: "The query of the step records is captured in each theme and viewport" }),
		"The query of the step records is captured in the light theme and the dark theme, each as a wide window, a narrow window and a phone show it, under the capture directory of the feature.",
		captures.inEachTheme(),
	],
};
