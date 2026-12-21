import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";

const { feature } = withAction(new Haibun());

export const features: TKirejiExport = {
	"A refusal no line reads": [feature({ feature: "A refusal no line reads" }), "The page states a refusal's cause, and no line reads it.", "Backgrounds: refused-page"],
};
