import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";

const wayfareStepper = new WayfareStepper();

const { waypointWithProof } = withAction(wayfareStepper);

export const dataIsReady = "Data is ready";
export const varsAreSetup = "Variables are setup";

export const backgrounds = {
	"Setup for Tests": [
		"Define reusable outcomes for testing.",
		waypointWithProof({ outcome: varsAreSetup, proof: 'given greeting as "Hello"' }),
		waypointWithProof({ outcome: dataIsReady, proof: 'given dataStatus as "ready"' }),
	],
};
