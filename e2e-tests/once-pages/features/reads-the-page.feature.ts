import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";

const { feature } = withAction(new Haibun());

export const features: TKirejiExport = {
	"A page whose view stays closed": [
		feature({ feature: "A page whose view stays closed" }),
		"The page draws its button, and no line presses it, so the page never loads the view's chunk.",
		"Backgrounds: opened-page",
	],
};
