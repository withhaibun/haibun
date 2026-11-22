import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import ActivitiesStepper from "@haibun/core/steps/wayfare-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

export const Release_at = "Release is at";
export const phase = "phase";
export const Release_domain = "release_domain";
export const effort = "effort";

const { activity } = withAction(new ActivitiesStepper());
const { showVar } = withAction(new VariablesStepper());

export const features: TKirejiExport = {
	"Workflow backgrounds": [
		activity({ activity: "Work through the phases" }),
		"Advance the release phase by one step when it is before the requested phase.",
		showVar({ what: "phase" }),

		wayfareHeading("Work through the phases"),
		"Calling a waypoint without ensure will always run the activity body once.",
		`until whenever variable ${phase} is less than requested, Do work within "5s"`,
		`waypoint ${Release_at} {requested} with didn't variable ${phase} is less than requested`,

		wayfareHeading("Do work"),
		showVar({ what: "effort" }),
		`whenever didn't variable ${effort} exists, set ${effort} as number to 0`,
		`increment ${effort}`,
		`increment ${phase}`,
		`waypoint Do work`,
	],
};
