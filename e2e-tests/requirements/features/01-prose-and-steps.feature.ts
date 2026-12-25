import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Prose and steps": [
		feature({ feature: "Prose and steps" }),
		`These features specify how the engine reads and proves lines, one scenario per requirement, for every surface: a feature line, an RPC or MCP call, the LSP, a page's call and a model's tool call. A scenario whose step a stepper doesn't declare yet is a pending scenario: its lines don't resolve or run, and actuality's summary counts it as pending until the engine provides the step.`,

		scenario({ scenario: "A sentence is prose and a lowercase line is one step" }),
		"A feature line, an RPC call, the LSP, a page and a model's tool call all read a line this way.",
		"This sentence frames the steps that follow it, and it passes.",
		'given greeting as "hello"',
		'variable greeting is "hello"',

		scenario({ scenario: "A placeholder takes a literal, a variable or a value of its domain" }),
		"A bare term that starts with a symbol, as a CSS selector does, is a literal, and any other bare term that isn't a variable or a domain value is refused.",
		'given alerts as "#alerts .item.active"',
		'variable alerts is "#alerts .item.active"',
		'given who as "Ada"',
		'given {who} greeted as "yes"',
		'variable Ada greeted is "yes"',
		"unknown whether variable greeting is unsetTerm",

		scenario({ scenario: "Every surface validates a line against the same steps" }),
		"The LSP, a page and a model validate a line against the steps the executor runs.",
		'given checked as validate step "variable greeting exists"',
		'variable checked.method is "VariablesStepper-exists"',

		scenario({ scenario: "A line and its term convert both ways through one registry" }),
		'line "given greeting as \\"hello\\"" renders from its term as written',

		scenario({ scenario: "A waypoint whose name starts with an article resolves" }),
		"A waypoint's outcome is matched as written, so an ensured statement matches the name it states.",
		wayfareHeading("Lay the table"),
		'given laid as "yes"',
		'waypoint The table is laid with variable laid is "yes"',
		"ensure The table is laid",
	],
};
