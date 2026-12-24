/** Shu's capture waypoints: the page in its light theme and its dark theme, and the page with its text at the largest size, each captured
 *  through web-playwright's `viewportCaptures` at a wide, a narrow and a mobile viewport. Actuality's storage writes each screenshot under the capture directory of the feature.
 *
 *  U-DECISION: the theme is chosen through the page settings' theme control, which stores the reader's preference and sets the
 *  document's `data-theme`, the attribute `SHU_TOKENS` and the graph scene's `applyTheme()` read. Every view therefore reaches the
 *  theme the way a reader's choice reaches it. The waypoint returns the preference to Auto after the dark captures, so the steps after
 *  it read the page in the theme the operating system prefers. */
import type { TKirejiExport, TKirejiStep } from "@haibun/core/kireji/derivations/withAction.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";
import { roleTarget } from "@haibun/web-playwright/domains.js";
import { viewportCaptures } from "@haibun/web-playwright/waypoints/backgrounds/capture.feature.ts";
import { PAGE_SETTINGS_TITLE, SHU_ATTR } from "@haibun/shu/domains/elements.js";
import { SCALES, THEMES } from "@haibun/shu/page/domains/settings.js";
import { stateIs } from "@haibun/shu/test/step-ui.js";

/** The variables that hold the page settings' control, which opens the drawer that holds the theme and size controls, and the
 *  button of a choice a wayfare presses, each located by its role and its whole name. */
const SETTINGS = "shu page settings";
const CHOICE = "shu setting choice";
const BUTTON = "button";
const [AUTO, LIGHT, DARK] = THEMES;
const [, MEDIUM, , LARGEST] = SCALES;
const expandedIs = (open: boolean): string => stateIs(SETTINGS, SHU_ATTR.ARIA_EXPANDED, String(open));

/** The steps that open the page settings, press the button of the theme or the size, wait until the button states it is pressed, and close them. */
const chooseSetting = ({ label }: (typeof THEMES)[number] | (typeof SCALES)[number]): string[] => [
	`set ${SETTINGS} as page-role to "${roleTarget(BUTTON, PAGE_SETTINGS_TITLE, { exactly: true })}"`,
	`click ${SETTINGS}`,
	expandedIs(true),
	`set ${CHOICE} as page-role to "${roleTarget(BUTTON, label, { exactly: true })}"`,
	`click ${CHOICE}`,
	stateIs(CHOICE, SHU_ATTR.ARIA_PRESSED, String(true)),
	'press "Escape"',
	expandedIs(false),
];

/** The phrases a feature states, each a wayfare below. */
export const captures = {
	inEachTheme: () => "capture the page in the light and dark themes, wide, narrow and mobile",
	atLargestText: () => "capture the page at the largest text size, wide, narrow and mobile",
};

// X-DECISION: the corner popover holds one drawer; captures set the theme before opening the drawer they show
/** The steps that capture the page in each theme and viewport, with the steps `shown` run after each theme is chosen and before its
 *  screenshots, so a drawer the page shows is open in them: choosing a theme opens the settings drawer, which closes any other. */
export const capturedWith = (shown: readonly TKirejiStep[]): TKirejiStep[] => [
	...chooseSetting(LIGHT),
	...shown,
	...viewportCaptures,
	...chooseSetting(DARK),
	...shown,
	...viewportCaptures,
	...chooseSetting(AUTO),
];

export const backgrounds: TKirejiExport = {
	"Shu captures": [
		"A capture of a shu page screenshots it in the light theme and then the dark theme, each as a wide window, a narrow window and a phone show it. The page settings' theme control chooses each theme, and the theme returns to Auto after the last screenshot.",
		wayfareHeading("Capture the page in each theme and viewport"),
		...capturedWith([]),
		`waypoint ${captures.inEachTheme()}`,
		"A reader who chooses the largest text size reads the same page: at each width it wraps rather than growing past the window. The size returns to M after the last screenshot.",
		wayfareHeading("Capture the page at the largest text size"),
		...chooseSetting(LARGEST),
		...viewportCaptures,
		...chooseSetting(MEDIUM),
		`waypoint ${captures.atLargestText()}`,
	],
};
