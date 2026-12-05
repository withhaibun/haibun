import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";

import { WEB_SERVER } from "./int/web-server.feature.ts";

const { wayfare, ensure } = withAction(new WayfareStepper());
const { set, compose } = withAction(new VariablesStepper());

/** The web server route that serves the pages. */
export const PAGES_ROUTE = "/static";
/** The directory under the test files that holds the pages. */
export const PAGES_DIRECTORY = "page-visits";
export const knowsTheSitePages = "Knows the site pages";
export const pagesVisited = "pagesVisited";
export const haibunUrl = "haibunUrl";
const siteBase = "siteBase";

export const backgrounds: TKirejiExport = {
	"Page visit outcomes": [
		`Define reusable outcomes using web-playwright and variables.
		Outcomes can capture page state and navigate efficiently.`,

		wayfare({ wayfare: knowsTheSitePages }),
		set({ what: siteBase, value: `"${WEB_SERVER}${PAGES_ROUTE}/"` }),
		compose({ what: haibunUrl, template: `{${siteBase}}haibun.html` }),
		compose({ what: "mainUrl", template: `{${siteBase}}main.html` }),
		set({ what: pagesVisited, value: "0" }),
		`waypoint ${knowsTheSitePages} with variable ${siteBase} exists`,

		wayfare({ wayfare: "Navigate to any site page" }),
		ensure({ outcome: knowsTheSitePages }),
		set({ what: pagesVisited, value: `${pagesVisited} + 1` }),
		"go to the {page} webpage",
		"waypoint Navigate to {page} with variable BrowserPage:0.uri is {page}",
		`↑ Parameterized outcome - use with: ensure Navigate to mainUrl, ensure Navigate to haibunUrl.`,
	],
};
