import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { CLASS_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { sourceAddress } from "@haibun/core/lib/domains/source-link.js";
import { SHOW_SOURCE_METHOD } from "@haibun/core/lib/step-discovery.js";
import { paneHref } from "@haibun/shu/page/derivations/pane-kinds.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SHU_TARGETS } from "@haibun/shu/domains/concern-targets.js";
import { typeNotHeldCause } from "@haibun/shu/page/derivations/view-query.js";
import { holdsText } from "@haibun/shu/test/step-ui.js";
import { captures } from "@haibun/shu/waypoints/backgrounds/capture.feature.ts";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const wp = new WebPlaywright();
const { serveShuApp } = withAction(new ShuStepper());
const { gotoPage, click, waitFor } = withAction(wp);
const { feature, scenario } = withAction(new Haibun());

const host = configuredServiceHost();
const NOT_HELD = "Nonesuch";
/** The source that declares the core steps. */
const DECLARING = { package: "@haibun/core", path: "modules/core/src/steps/haibun-stepper.ts" };
/** The link to the query of the step records, which the refusal offers. */
const HELD_STEPS = SHU_TARGETS["query-held-type"](SEQ_PATH_LABEL);
/** The address of the class of the step records, below the instance's origin. */
const CLASS_ADDRESS = recordAddress(recordsAt(""), CLASS_LABEL, SEQ_PATH_LABEL);

export const features: TKirejiExport = {
	"An address names a type": [
		feature({ feature: "An address outlives the actuality it was made in" }),

		scenario({ scenario: "Setup" }),
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "address-test"',
		'exactly 1, whose "path" matches "/spa", show shu apps',

		scenario({ scenario: "An address names a type actuality doesn't hold" }),
		"An address can name a type that an earlier actuality held and this actuality doesn't. The page keeps the address, and its refusal states that actuality doesn't hold the type and links the query of each type actuality holds, since every caller here holds a read. Following the link of the step records opens their query.",
		gotoPage({ name: `"${host}/spa#?label=${NOT_HELD}"` }),
		holdsText(SHU_TARGETS["refusal-cause"], typeNotHeldCause(NOT_HELD)),
		click({ target: HELD_STEPS }),
		`matches BrowserPage:0.uri with "*label=${SEQ_PATH_LABEL}*"`,

		scenario({ scenario: "A record is opened at its own address" }),
		"Every record has an address below the instance's records, by its type and its id. A browser that opens the address is shown the page at that record, with the page's scripts and the calls it makes found from there. Here the record is the class of the step records.",
		gotoPage({ name: `"${host}${CLASS_ADDRESS}"` }),
		waitFor({ target: SHU_TARGETS["entity-details"] }),
		holdsText(SHU_TARGETS["entity-details"], SEQ_PATH_LABEL),
		`matches BrowserPage:0.uri with "${host}${CLASS_ADDRESS}#*"`,

		scenario({ scenario: "The source that declares a step is opened from the step" }),
		"A step's definition links the line that declares it. This instance states no other address for its sources, so it serves the file itself, and the link opens it at that line beside the step. The file has an address of its own too, which a browser opens at the line its fragment names.",
		gotoPage({ name: `"${host}/spa${paneHref({ paneType: "step", method: SHOW_SOURCE_METHOD })}"` }),
		click({ target: SHU_TARGETS["step-definition-source"] }),
		holdsText(SHU_TARGETS["source-line"], "showSource"),
		gotoPage({ name: `"${sourceAddress(recordsAt(host), DECLARING)}#L2"` }),
		holdsText(SHU_TARGETS["source-line"], "import"),

		scenario({ scenario: "The query of the step records is captured in each theme and viewport" }),
		"The query of the step records is captured in the light theme and the dark theme, each as a wide window, a narrow window and a phone show it, under the capture directory of the feature.",
		captures.inEachTheme(),
	],
};
