/** The web-playwright waypoints: what a page shows, holds and waits for, read through the locator domains' properties.
 *  Each wayfare sets the `web page target` variable to its argument, typed as the domain whose properties it reads, and
 *  proves the property; a feature's line states the outcome, which resolves to the wayfare. A waypoint that reads the page at
 *  once states the same read as its proof, over its target named in place, so a negation of it reads the page alone. `wait for` and
 *  `wait until … is gone` are steps themselves: they hold the target's domain, which a waypoint's set couldn't keep. */
import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { DOMAIN_PAGE_LOCATOR, DOMAIN_PAGE_TEST_ID, targetInPlace, testIdInPlace } from "@haibun/web-playwright/domains.js";
import { FEATURE_HEADING, wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

/** The variable that holds the target each wayfare sets, which the wayfare's read of it proves. */
const TARGET = "web page target";
/** The page's body and the element of the test id `{testId}`, each named in place, which a proof reads. */
const BODY = "body";
const TEST_ID_IN_PLACE = testIdInPlace("{testId}");
/** The read of the text of the page's body and the count of the elements a test id locates, over `target`. */
const bodyHolds = (target: string): string => `variable ${target}.text contains {text}`;
const counted = (target: string): string => `variable ${target}.count is more than "0"`;
/** How long a wayfare's wait lets the page take: the timeout a browser step takes by default. */
const WAIT = "30s";

/** The phrases a feature states, each one a wayfare below or one of web-playwright's wait steps. */
export const page = {
	see: (text: string) => `see ${text}`,
	hasTestId: (testId: string) => `has test id ${testId}`,
	waitFor: (target: string) => `wait for ${target}`,
	waitForUri: (pattern: string) => `wait until URI matches ${pattern}`,
	waitForGone: (target: string) => `wait until ${target} is gone`,
	testIdIsGone: (testId: string) => `test id ${testId} is gone`,
};

export const backgrounds: TKirejiExport = {
	"Web pages": [
		"A page states what it shows, what it holds, and what it waits for, each read of an element made through the properties of the domain that locates it.",
		`${FEATURE_HEADING.wayfare}: See the text on the page's body`,
		"The body's text holds the text, read in place: only the verdict and the text's length cross to the step.",
		`set ${TARGET} as ${DOMAIN_PAGE_LOCATOR} to "${BODY}"`,
		bodyHolds(TARGET),
		`waypoint ${page.see("{text}")} with ${bodyHolds(targetInPlace(DOMAIN_PAGE_LOCATOR, BODY))}`,
		wayfareHeading("Hold where the page holds an element with the test id"),
		`An element the test id locates counts more than zero, the test id matched exactly.`,
		`set ${TARGET} as ${DOMAIN_PAGE_TEST_ID} to {testId}`,
		counted(TARGET),
		`waypoint ${page.hasTestId("{testId}")} with ${counted(TEST_ID_IN_PLACE)}`,
		wayfareHeading("Wait until the address of the browser page matches"),
		`The wait proves the tab's address against the pattern, and fails where it doesn't match in time.`,
		`until matches BrowserPage:0.uri with {pattern} within "${WAIT}"`,
		`waypoint ${page.waitForUri("{pattern}")}`,
		wayfareHeading("Wait until a test id is gone"),
		`The wait proves the element the test id locates, matched exactly, stops showing, and fails where it is still shown in time.`,
		`set ${TARGET} as ${DOMAIN_PAGE_TEST_ID} to {testId}`,
		`until variable ${TARGET}.visible is "false" within "${WAIT}"`,
		`waypoint ${page.testIdIsGone("{testId}")}`,
	],
};
