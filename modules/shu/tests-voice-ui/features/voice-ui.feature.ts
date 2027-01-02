import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import VoiceUITestStepper from "@haibun/shu/test/voice-ui-test-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { SHU_TARGETS } from "@haibun/shu/domains/concern-targets.js";
import { createStepUI, focusedOn } from "@haibun/shu/test/step-ui.js";
import { typedTerm } from "@haibun/core/lib/steps/domains/binding.js";
import { DOMAIN_PAGE_LOCATOR } from "@haibun/web-playwright/domains.js";
import { VOICE_UI_TEST_COMPONENT } from "@haibun/shu/test/voice-ui-test-stepper.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const wp = new WebPlaywright();
const { serveShuApp } = withAction(new ShuStepper());
const { serveTestComponent } = withAction(new VoiceUITestStepper());
const { gotoPage } = withAction(wp);
const { feature, scenario } = withAction(new Haibun());
const { enterStepMode } = createStepUI(wp);

const host = configuredServiceHost();
/** The test component's mic button, which the component draws in its shadow root. */
const MIC = typedTerm(DOMAIN_PAGE_LOCATOR, `${VOICE_UI_TEST_COMPONENT} button`);

export const features: TKirejiExport = {
	"UI extension propagation: domain ui → concern catalog → SPA actions bar": [
		feature({ feature: "ui extensions on a vertex domain render as custom elements in the SPA chat row" }),

		scenario({ scenario: "Setup" }),
		serveShuApp({ path: '"/spa"' }),
		serveTestComponent({}),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "voice-ui-test"',

		scenario({ scenario: "Open the SPA and enter step mode" }),
		"Choosing the Step mode focuses the step selector, so the reader types a step at once.",
		gotoPage({ name: `"${host}/spa"` }),
		"page has settled",
		...enterStepMode,
		focusedOn(SHU_TARGETS["step-select"]),

		scenario({ scenario: "ui-extension custom element renders inside the actions bar chat row" }),
		"The test component, declared as a ui extension on the test domain, travels through the concern catalog to the SPA, which auto-loads it and renders it in the actions bar's chat-row slot. That slot is carried by the `step` and `ask` input modes, so the component's mic button appears once step mode is open.",
		`wait for ${MIC}`,
	],
};
