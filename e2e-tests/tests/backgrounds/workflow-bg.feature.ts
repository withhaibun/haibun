import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

export const Release_at = "Release is at";
export const phase = "phase";
export const Release_domain = "release_domain";
export const effort = "effort";

const { wayfare } = withAction(new WayfareStepper());
const { showVar } = withAction(new VariablesStepper());

export const backgrounds: TKirejiExport = {
	"Workflow backgrounds": [
		wayfare({ wayfare: "Work through the phases" }),
		"Advance the release phase by one step when it is before the requested phase.",
		showVar({ what: "phase" }),

		wayfareHeading("Work through the phases"),
		"Calling a waypoint without ensure will always run the wayfare once.",
		`until whenever variable ${phase} is less than requested, Do work within "5s"`,
		`waypoint ${Release_at} {requested} with not that variable ${phase} is less than requested`,

		wayfareHeading("Do work"),
		showVar({ what: "effort" }),
		`whenever not that variable ${effort} exists, set ${effort} as number to 0`,
		`set ${effort} to ${effort} + 1`,
		`set ${phase} to the value after ${phase}`,
		`waypoint Do work`,
	],
};
