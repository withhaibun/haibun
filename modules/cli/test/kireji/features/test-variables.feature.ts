import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";

import { dataIsReady, varsAreSetup } from "../backgrounds/setup.feature.ts";

const wayfareStepper = new WayfareStepper();
const variablesStepper = new VariablesStepper();

const { wayfare, ensure } = withAction(wayfareStepper);
const { given, is: variableIs } = withAction(variablesStepper);

export const features = {
	"Test Kireji Variables and Outcomes": [
		"This feature tests variables and outcomes using kireji format.",
		"Variables can be set, checked, and composed.",
		"Outcomes are automatically loaded from backgrounds.",
		wayfare({ wayfare: "Test variable operations" }),
		ensure({ outcome: varsAreSetup }),
		variableIs({ what: "greeting", value: "Hello" }),
		given({ what: "name", value: "World" }),
		given({ what: "fullGreeting", value: '"{greeting}{name}"' }),
		variableIs({ what: "fullGreeting", value: "HelloWorld" }),
		wayfare({ wayfare: "Test outcomes" }),
		ensure({ outcome: dataIsReady }),
		variableIs({ what: "dataStatus", value: "ready" }),
		ensure({ outcome: dataIsReady }),
	],
};
