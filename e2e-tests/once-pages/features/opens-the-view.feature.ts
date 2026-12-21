import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import WebPlaywright from "@haibun/web-playwright/web-playwright-stepper.js";
import { OPEN_VIEW, VIEW_OPENED } from "../page/labels.ts";

const { feature } = withAction(new Haibun());
const { click, waitFor } = withAction(new WebPlaywright());

export const features: TKirejiExport = {
	"A page whose view a line opens": [
		feature({ feature: "A page whose view a line opens" }),
		"A line presses the page's button, so the page loads the view's chunk and draws the view.",
		"Backgrounds: opened-page",
		click({ target: `"${OPEN_VIEW}"` }),
		waitFor({ target: `"${VIEW_OPENED}"` }),
	],
};
