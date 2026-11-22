import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { loggedIn, dataLoaded } from "../backgrounds/outcomes.feature.js";

const wayfareStepper = new WayfareStepper();
const variablesStepper = new VariablesStepper();

const { wayfare, ensure } = withAction(wayfareStepper);
const { is: variableIs } = withAction(variablesStepper);

export const features = {
	"Test Outcomes": [
		"This feature tests outcomes using kireji format.",
		"Outcomes are automatically loaded from backgrounds.",
		wayfare({ wayfare: "Test outcome caching" }),
		ensure({ outcome: loggedIn }),
		variableIs({ what: "loggedIn", value: "true" }),
		ensure({ outcome: loggedIn }),
		ensure({ outcome: dataLoaded }),
		variableIs({ what: "dataReady", value: "yes" }),
	],
};
