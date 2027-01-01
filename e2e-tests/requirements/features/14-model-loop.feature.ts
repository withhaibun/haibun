import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"A model proposes lines and the engine proves them": [
		feature({ feature: "A model proposes lines and the engine proves them" }),
		"A turn sends a model what it needs as lines, the model proposes lines under the speaker's capability, and the engine proves, refutes or leaves each one unknown and returns the proof, the refusal or the first unmet goal as lines.",

		scenario({ scenario: "A proposed action runs only under a capability that grants it" }),
		"A turn calls each line a model proposes under the speaker's capability, as holding only proves a statement under the actions it names.",
		`holding only "VariablesStepper:given,Read:${Access.unrestricted}", given x as "1"`,
		'variable x is "1"',

		scenario({ scenario: "A proposed action the capability doesn't grant doesn't run" }),
		`given proposal as unknown whether holding only "Read:${Access.unrestricted}", given x as "2"`,
		'variable proposal.action is "VariablesStepper:given"',
		'variable x is "1"',
	],
};
