/** The web-playwright capture waypoint: a screenshot of the page at each viewport of `CAPTURE_VIEWPORTS`, which actuality's storage
 *  writes under the capture directory of the feature. A library that sets a page's theme composes `viewportCaptures` after each theme
 *  it chooses, so every group captures its pages through the same steps.
 *
 *  U-DECISION: a capture composes web-playwright's resize, settle and screenshot steps, and returns the page to `DEFAULT_VIEWPORT`
 *  after its last screenshot, so the steps after it read the page at its opening size. A feature that emulates a device reads the
 *  default viewport after a capture.
 *  U-DECISION: web-playwright doesn't hold a step that emulates a colour scheme, so the page's own preference sets the theme, and an
 *  application's library sets that preference through the page's controls. A mobile capture is the phone's viewport, without its touch pointer,
 *  since a context's device is fixed as the feature opens it. */
import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { CAPTURE_VIEWPORTS, DEFAULT_VIEWPORT } from "@haibun/web-playwright/domains.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const resizeTo = ({ width, height }: { width: number; height: number }): string => `resize window to ${width}x${height}`;

/** The steps that screenshot the page at each capture viewport, then return it to the default viewport. */
export const viewportCaptures: readonly string[] = [
	...Object.values(CAPTURE_VIEWPORTS).flatMap((viewport) => [resizeTo(viewport), "page has settled", "take a screenshot"]),
	resizeTo(DEFAULT_VIEWPORT),
];

/** The phrases a feature states, each a wayfare below. */
export const capture = {
	atEachViewport: () => "capture the page wide, narrow and mobile",
};

export const backgrounds: TKirejiExport = {
	"Page captures": [
		"A capture screenshots the page as a wide window, a narrow window and a phone show it. Each screenshot follows the page's settling, and the page returns to its default size after the last one.",
		wayfareHeading("Capture the page wide, narrow and mobile"),
		...viewportCaptures,
		`waypoint ${capture.atEachViewport()}`,
	],
};
