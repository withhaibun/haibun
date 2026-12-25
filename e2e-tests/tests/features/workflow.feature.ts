import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";

import { effort, Release_at, Release_domain } from "../backgrounds/workflow-bg.feature.ts";

const { ensure } = withAction(new WayfareStepper());
const { given, is } = withAction(new VariablesStepper());
const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	workflow: [
		feature({ feature: "Workflow" }),
		`This feature uses ordered domains, waypoints (proofs) and wayfares. The background Do work wayfare adds one to an effort counter and sets the release phase to the value after it. An ensure statement attempts the proof first and runs the wayfare only when the proof fails.`,

		`declare ordered set ${Release_domain} as "concept" and "plan" and "dev" and "prod"`,
		given({ what: "phase", value: `${Release_domain}:"concept"` }),

		"Reach 'dev' by ensuring release is at dev.",
		scenario({ scenario: "Promote to dev using Do work" }),

		ensure({ outcome: `${Release_at} "dev"` }),
		"Promoting from concept to plan to dev adds one to the effort twice.",
		is({ what: effort, value: '"2"' }),

		`Ensuring an earlier phase doesn't add effort.`,
		scenario({ scenario: "A phase already reached doesn't run Do work" }),
		ensure({ outcome: `${Release_at} "plan"` }),
		`Ensuring plan leaves the effort unchanged.`,
		is({ what: effort, value: '"2"' }),

		"Reach 'prod' by ensuring release is at prod.",
		scenario({ scenario: "Promote to prod using Do work" }),
		ensure({ outcome: `${Release_at} "prod"` }),
		"Promoting to prod adds one to the effort, which is then 3.",
		is({ what: effort, value: '"3"' }),

		scenario({ scenario: "Check final phase variable" }),
		is({ what: "phase", value: '"prod"' }),
	],
};
