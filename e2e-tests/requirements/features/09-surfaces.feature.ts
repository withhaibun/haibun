import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { declarations } from "@haibun/core/waypoints/backgrounds/declarations.feature.ts";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { requiredModuleOption } from "@haibun/core/lib/held-module-options.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const { feature, scenario } = withAction(new Haibun());
const MCP = `${localOrigin(Number(requiredModuleOption("HAIBUN_O_MCPSTEPPER_PORT")))}/mcp`;

export const features: TKirejiExport = {
	"One path for every surface": [
		feature({ feature: "One path for every surface" }),
		`Every surface proves through one entry: the executor, RPC, MCP, a call by name from a goal or a walk, the remote stepper proxy, a model's tool call, the LSP's resolver, show steps and the Unification view, and the step graph's lint.`,

		scenario({ scenario: "Show steps lists only what the caller may call" }),
		'serve mcp tools at "/mcp"',
		'webserver is listening for "surfaces"',
		`accept authority from "ranger" for "TestServer:protected,Read:${Access.unrestricted}"`,
		`at least 1, whose "method" is "TestServer-protectedRpcPing", matching "TestServer-protected", mcp steps shown by "${MCP}" to "ranger"`,
		`mcp call "TestServer-protectedRpcPing" to "${MCP}" signed by "ranger" for "TestServer:protected"`,

		scenario({ scenario: "The unification reads the same rules" }),
		"show unification",
		"The unification reads the facts that held at an earlier step, as a step records it and as a page reads it.",
		'as of "0.1", show unification',

		scenario({ scenario: "A model's tool call and a line reach the same term" }),
		`A call writes one SeqPath record, which holds the call's parameters and result, the model and the ask of its turn, its delegation and the read level it ran under.`,
		'call "VariablesStepper-given" with {"what": "x", "value": "1"} is the line "given x as \\"1\\""',

		scenario({ scenario: "A definition links the schema of its step's result, which is a list of its own" }),
		"Every page and agent loads the definitions as it starts, and needs a result's schema only once it has the result.",
		'given linking as matching "Haibun-showSource", show step definitions',
		'variable linking.steps.0._links.resultSchema.params.statement is "show result schemas"',
		'given linked as matching "Haibun-showSource", show result schemas',
		'variable linked.steps.0.outputSchema.type is "object"',

		scenario({ scenario: "The step definitions list each predicate that no definition states, and a domain's membership is member_of" }),
		"given shown as show step definitions",
		'matches shown.predicates with "*\\"name\\":\\"member_of\\"*\\"method\\":\\"VariablesStepper-isIn\\"*"',
		'given membership as line "\\"soup\\" is in courses" renders from its term as written',
		'variable membership.statement.functor is "member_of"',

		scenario({ scenario: "A list a read returns is narrowed, ordered, skipped, limited, counted and iterated by combinators that compose with the read" }),
		'given first as limited to 1, ordered by "method", matching "Haibun-showStep", show steps',
		'variable first.steps.0.method is "Haibun-showStepDefinitions"',
		"given counted as counting show steps",
		'variable counted.total is more than "3"',
		'given last as limited to 1, ordered by "method" descending, matching "Haibun-showStep", show steps',
		'variable last.steps.0.method is "Haibun-showSteps"',
		'given second as limited to 1, skipping 1, ordered by "method", matching "Haibun-showStep", show steps',
		'variable second.steps.0.method is "Haibun-showSteps"',
		'exactly 2, matching "Haibun-showStep", show steps',
		'at least 3, whose "stepperName" matches "Haibun", show steps',
		'given each as limited to 1 per "stepperName", show steps',
		'variable each.total is more than "3"',
		`given narrowedCount as holding only "Read:${Access.unrestricted}", counting show steps`,
		'variable narrowedCount.total is more than "3"',
		'for each step of whose "method" matches "Haibun-show", show steps: matching step.method, show steps',
		declarations.shows,
	],
};
