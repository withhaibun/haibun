import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Conversations as features": [
		feature({ feature: "Conversations as features" }),
		`A conversation between people and a model is an actuality, each turn a scenario, and each claim, question or action a step that the engine proves, refutes or leaves unknown, under the speaker's capability, with prose as its framing. It depends on one path for every surface, a capability per speaker, products as facts and one vocabulary.`,

		scenario({ scenario: "A turn's lines are proved under the speaker's capability" }),
		"A turn proves each of its lines under the actions its speaker holds, as holding only proves a statement under the actions it names, so a line its speaker may state holds; 14-model-loop refuses one it may not.",
		`holding only "VariablesStepper:given,Read:${Access.unrestricted}", given dinner as "ready"`,
		'variable dinner is "ready"',
	],
};
