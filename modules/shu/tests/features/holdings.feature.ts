import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport, type TKirejiStep } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import { CAPTURE_VIEWPORTS, DEFAULT_VIEWPORT } from "@haibun/web-playwright/domains.js";
import { page } from "@haibun/web-playwright/waypoints/backgrounds/page.feature.ts";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { HOLDINGS_IN_ORDER } from "@haibun/core/lib/domains/holding.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { quotedTerm } from "@haibun/core/lib/steps/domains/quoted-term.js";
import { Access, AccessQuery, type AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { HOLDING_SAID, SHU_ATTR, UNIFICATION_SECTION } from "@haibun/shu/domains/elements.js";
import { PHRASE } from "@haibun/shu/domains/guide.js";
import { ACCESS_OPENS_SAID, AVAILABLE_SAID, accessSaid } from "@haibun/shu/page/derivations/holding-said.js";
import { routeHash } from "@haibun/shu/page/derivations/address.js";
import { READY } from "@haibun/shu/page/derivations/forward-sections.js";
import { FORWARD, GOALS } from "@haibun/shu/page/derivations/unification-entries.js";
import { CHAINING, CHAINING_PARAM } from "@haibun/shu/page/domains/route.js";
import { attributeMatches, holdsText, inState, pageFollowsActuality, stateIs } from "@haibun/shu/test/step-ui.js";
import { capturedWith, captures } from "@haibun/shu/waypoints/backgrounds/capture.feature.ts";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const { serveShuApp } = withAction(new ShuStepper());
const { gotoPage, click, hoverOver, setValue, goBack, reloadPage, resizeWindow } = withAction(new WebPlaywright());
const { feature, scenario } = withAction(new Haibun());

/** The application's address, whose search reads the step records at every level. */
const APP = `${configuredServiceHost()}/spa${routeHash({ label: SEQ_PATH_LABEL, access: AccessQuery.all })}`;
/** The title of the access indicator at `level`: the records shown, a count of each category of what the page holds, and what a press opens. */
const titleAt = (level: AccessQueryLevel): string =>
	`*${accessSaid(undefined, level, undefined, 0).replace(ACCESS_OPENS_SAID, "")}${AVAILABLE_SAID} *${HOLDINGS_IN_ORDER.map((category) => HOLDING_SAID[category].counted).join("*")}*${ACCESS_OPENS_SAID}`;
/** Waits until the view reasons in `direction`, by the choice it draws and by the page's address. */
const reasons = (direction: string): string[] => [
	stateIs(T["unification-direction"](direction), SHU_ATTR.ARIA_PRESSED, "true"),
	page.waitForUri(quotedTerm(`*${CHAINING_PARAM}=${direction}*`)),
];
/** Waits until the view draws what the forward direction lists. */
const listsForward = (): string[] => [
	holdsText(T["unification-section"](READY), UNIFICATION_SECTION[READY]),
	holdsText(T["unification-section"](FORWARD.reachable), UNIFICATION_SECTION[FORWARD.reachable]),
];

/** Opens the panel of the access indicator, and waits until it draws each category of what the page holds. */
const opensHeld = (): TKirejiStep[] => [
	click({ target: T["access-indicator"] }),
	...HOLDINGS_IN_ORDER.map((category) => holdsText(T["permissions-holding"](category), PHRASE[HOLDING_SAID[category].phrase].said)),
];

export const features: TKirejiExport = {
	"What a page holds leads to what follows from it": [
		feature({ feature: "What a page holds leads to what follows from it" }),
		"A proof starts from what its reader holds: who they are, what they may do, the credentials they can present, the facts they read, the work that is open and what isn't settled. The page strip's lower right corner states these, and leads to the Unification view's forward direction, which reasons from them. Its backward direction starts from a goal.",

		scenario({ scenario: "Setup" }),
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "holdings-test"',

		scenario({ scenario: "The access indicator states what the page holds, in six categories, and what it opens" }),
		"The indicator says who the page is taken for, and its title states the rest: the records shown, the count of each category and what a press opens. The page reads what it holds as a reader first points at the indicator, since most readers never do.",
		gotoPage({ name: quotedTerm(APP) }),
		pageFollowsActuality(),
		hoverOver({ target: T["access-indicator"] }),
		attributeMatches(T["access-indicator"], "title", titleAt(AccessQuery.all)),
		...opensHeld(),
		"Who the reader is here comes first, so it shows without a scroll where a phone gives the panel the least height. The guide explains each phrase of the panel, and an instance serves it to a reader who has no access yet.",
		resizeWindow(CAPTURE_VIEWPORTS.mobile),
		inState(T.identity, "inView", true),
		resizeWindow(DEFAULT_VIEWPORT),
		...capturedWith(opensHeld()),

		scenario({ scenario: "What is held is stated at the level the reader chose" }),
		"A list and a graph show the records of the chosen level, so the indicator counts what is held at that level too.",
		...opensHeld(),
		setValue({ what: quotedTerm(Access.unrestricted), field: T["read-level"] }),
		attributeMatches(T["access-indicator"], "title", titleAt(Access.unrestricted)),
		setValue({ what: quotedTerm(AccessQuery.all), field: T["read-level"] }),
		attributeMatches(T["access-indicator"], "title", titleAt(AccessQuery.all)),

		scenario({ scenario: "The panel opens the forward direction, and the address holds the direction" }),
		"Forward, the view lists the steps the page may call now and what steps lead to. No step was called, so each outcome is reachable, and its own badge still states whether it is proved. The direction is part of the address, so a reload keeps it and Back returns to the direction before.",
		click({ target: T["permissions-forward"] }),
		...reasons(CHAINING.forward),
		...listsForward(),
		captures.inEachTheme(),
		click({ target: T["unification-direction"](CHAINING.backward) }),
		stateIs(T["unification-direction"](CHAINING.backward), SHU_ATTR.ARIA_PRESSED, "true"),
		page.waitFor(T["unification-section"](GOALS)),
		page.waitForGone(T["unification-section"](READY)),
		captures.inEachTheme(),
		goBack({}),
		...reasons(CHAINING.forward),
		reloadPage({}),
		pageFollowsActuality(),
		...reasons(CHAINING.forward),
		...listsForward(),
	],
};
