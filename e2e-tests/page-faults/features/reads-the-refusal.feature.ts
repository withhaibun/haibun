import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import WebPlaywright from "@haibun/web-playwright/web-playwright-stepper.js";
import { SHU_TARGETS } from "@haibun/shu/domains/concern-targets.js";

const { feature } = withAction(new Haibun());
const { waitFor } = withAction(new WebPlaywright());

export const features: TKirejiExport = {
	"A refusal a line reads": [
		feature({ feature: "A refusal a line reads" }),
		"The page states a refusal's cause, and a line reads it.",
		"Backgrounds: refused-page",
		waitFor({ target: SHU_TARGETS["refusal-cause"] }),
	],
};
