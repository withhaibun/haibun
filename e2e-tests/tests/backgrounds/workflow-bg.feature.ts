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
		"Do work states no proof, so each line that applies it runs its wayfare once.",
		`until Do work and not that variable ${phase} is less than requested within "5s"`,
		`waypoint ${Release_at} {requested} with not that variable ${phase} is less than requested`,

		wayfareHeading("Start the count of the effort"),
		`given ${effort} as 0`,
		`waypoint The effort is counted with variable ${effort} exists`,

		wayfareHeading("Do work"),
		showVar({ what: "effort" }),
		"ensure The effort is counted",
		`given ${effort} as ${effort} + 1`,
		`given ${phase} as the value after ${phase}`,
		`waypoint Do work`,
	],
};
