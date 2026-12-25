/** The web-playwright waypoints: what a page shows, holds and waits for, read through the locator domains' properties.
 *  Each wayfare sets the `web page target` variable to its argument, typed as the domain whose properties it reads, and
 *  proves the property; a feature's line states the outcome, which resolves to the wayfare. A waypoint that reads the page at
 *  once states the same read as its proof, over its target named in place, so a negation of it reads the page alone. `wait for` and
 *  `wait until … is gone` are steps themselves: they hold the target's domain, which a waypoint's set couldn't keep. */
import { typedTerm } from "@haibun/core/lib/steps/domains/binding.js";
import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { DOMAIN_PAGE_CONCERN, DOMAIN_PAGE_LOCATOR } from "@haibun/web-playwright/domains.js";
import { FEATURE_HEADING, wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

/** The variable that holds the target each wayfare sets, which the wayfare's read of it proves. */
const TARGET = "web page target";
/** The page's body and the elements of the page target `{target}`, each named in place, which a proof reads. A keyed target's key
 *  is a JSON string, whose quotes end a CURIE's quoted id, so a target named in place is a plain one. */
const BODY = "body";
const TARGET_IN_PLACE = typedTerm(DOMAIN_PAGE_CONCERN, "{target}");
/** The read of the text of the page's body and the count of the elements a page target locates, over `target`. */
const bodyHolds = (target: string): string => `variable ${target}.text contains {text}`;
const counted = (target: string): string => `variable ${target}.count is more than "0"`;
/** How long a wayfare's wait lets the page take: the timeout a browser step takes by default. */
const WAIT = "30s";

/** The phrases a feature states, each one a wayfare below or one of web-playwright's wait steps. */
export const page = {
	see: (text: string) => `see ${text}`,
	holds: (target: string) => `page holds ${target}`,
	waitFor: (target: string) => `wait for ${target}`,
	waitForUri: (pattern: string) => `wait until URI matches ${pattern}`,
	waitForGone: (target: string) => `wait until ${target} is gone`,
};

export const backgrounds: TKirejiExport = {
	"Web pages": [
		"A page states what it shows, what it holds, and what it waits for, each read of an element made through the properties of the domain that locates it.",
		`${FEATURE_HEADING.wayfare}: See the text on the page's body`,
		"The body's text holds the text, read in place: only the verdict and the text's length cross to the step.",
		`given ${TARGET} as ${DOMAIN_PAGE_LOCATOR}:"${BODY}"`,
		bodyHolds(TARGET),
		`waypoint ${page.see("{text}")} with ${bodyHolds(typedTerm(DOMAIN_PAGE_LOCATOR, BODY))}`,
		wayfareHeading("Hold where the page holds an element of the page target"),
		`An element the page target locates counts more than zero, whether or not the page shows it.`,
		`given ${TARGET} as ${DOMAIN_PAGE_CONCERN}:"{target}"`,
		counted(TARGET),
		`waypoint ${page.holds("{target}")} with ${counted(TARGET_IN_PLACE)}`,
		wayfareHeading("Wait until the address of the browser page matches"),
		`The wait proves the tab's address against the pattern, and fails where it doesn't match in time.`,
		`until matches BrowserPage:0.uri with {pattern} within "${WAIT}"`,
		`waypoint ${page.waitForUri("{pattern}")}`,
	],
};
