import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";

const wayfareStepper = new WayfareStepper();
const variablesStepper = new VariablesStepper();

const { waypointWithProof } = withAction(wayfareStepper);
const { given } = withAction(variablesStepper);

export const loggedIn = "User is logged in";
export const dataLoaded = "Data is loaded";

export const backgrounds = {
	"Outcome Setup": [
		"Define reusable outcomes for testing.",
		given({ what: "username", value: "testuser" }),
		given({ what: "loggedIn", value: "true" }),
		waypointWithProof({ outcome: loggedIn, proof: 'given loggedIn as "true"' }),
		waypointWithProof({ outcome: dataLoaded, proof: 'given dataReady as "yes"' }),
	],
};
