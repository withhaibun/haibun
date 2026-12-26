import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";

import { WEB_SERVER } from "./int/web-server.feature.ts";

const { wayfare, ensure } = withAction(new WayfareStepper());
const { given } = withAction(new VariablesStepper());

/** The web server route that serves the pages. */
export const PAGES_ROUTE = "/static";
/** The directory that holds the pages, from the group's own. */
export const PAGES_DIRECTORY = "files/page-visits";
export const knowsTheSitePages = "Knows the site pages";
export const pagesVisited = "pagesVisited";
export const haibunUrl = "haibunUrl";
const siteBase = "siteBase";

export const backgrounds: TKirejiExport = {
	"Page visit outcomes": [
		`Define reusable outcomes using web-playwright and variables.
		Outcomes can capture page state and navigate efficiently.`,

		wayfare({ wayfare: knowsTheSitePages }),
		given({ what: siteBase, value: `"${WEB_SERVER}${PAGES_ROUTE}/"` }),
		given({ what: haibunUrl, value: `"{${siteBase}}haibun.html"` }),
		given({ what: "mainUrl", value: `"{${siteBase}}main.html"` }),
		given({ what: pagesVisited, value: "0" }),
		`waypoint ${knowsTheSitePages} with variable ${siteBase} exists`,

		wayfare({ wayfare: "Navigate to any site page" }),
		ensure({ outcome: knowsTheSitePages }),
		given({ what: pagesVisited, value: `${pagesVisited} + 1` }),
		"go to the {page} webpage",
		"waypoint Navigate to {page} with variable BrowserPage:0.uri is {page}",
		`↑ Parameterized outcome - use with: ensure Navigate to mainUrl, ensure Navigate to haibunUrl.`,
	],
};
