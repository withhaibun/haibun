import { describe, it, expect } from "vitest";
import { AStepper, READING, type TStatedRule } from "@haibun/core/lib/astepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { buildStepRegistry } from "@haibun/core/lib/step-registry.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { completionItems, patternToSnippet } from "./completion.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";

class SampleStepper extends AStepper {
	description = "Steps that navigate, set variables and click, for completion tests.";
	steps = declareSteps({
		navigateTo: { description: TEST_STEP, gwta: "navigate to {url}", action: async () => OK },
		setVariable: { description: TEST_STEP, gwta: "given {name} as {value}", action: async () => OK },
		waitSeconds: { description: TEST_STEP, gwta: "wait {seconds: number} seconds", action: async () => OK },
		clickButton: { description: TEST_STEP, exact: "click the submit button", action: async () => OK },
	});
}

class RuleStepper extends AStepper {
	description = "A step that holds the rules it is given, for completion tests.";
	constructor(private readonly held: TStatedRule[]) {
		super();
	}
	steps = declareSteps({ apply: { description: TEST_STEP, rules: () => this.held, reading: READING.apply } });
}

const completions = () => [...buildStepRegistry([new SampleStepper()], getDefaultWorld()).values()].flatMap((tool) => completionItems(tool.descriptor, tool.stepDef));

describe("LSP completion", () => {
	it("offers each step of actuality by its pattern, as a snippet, with its stepper and step", () => {
		expect(completions().map((item) => item.label)).toEqual(["navigate to {url}", "given {name} as {value}", "wait {seconds: number} seconds", "click the submit button"]);
		expect(completions()[0]).toMatchObject({ insertText: "navigate to ${1:url}", insertTextFormat: 2, detail: "From SampleStepper", documentation: "Internal Name: navigateTo" });
	});

	it("offers a step that holds rules as the outcome of each rule, marked with its description as a waypoint with its library, with where the waypoint is stated", () => {
		const rule = {
			outcome: "{m:meal} is ready",
			description: "Cook a meal",
			pattern: "{m: waypoint-argument} is ready",
			proof: [],
			wayfare: [],
			source: { path: "/b/meals.feature", lineNumber: 3 },
			library: "/b/meals.feature",
		};
		const tool = itemAt([...buildStepRegistry([new RuleStepper([rule])], getDefaultWorld()).values()], 0);
		expect(completionItems(tool.descriptor, tool.stepDef)).toEqual([
			{
				label: "{m:meal} is ready",
				kind: 15,
				insertText: "${1:m} is ready",
				insertTextFormat: 2,
				detail: "Cook a meal · waypoint · /b/meals.feature",
				documentation: "Waypoint stated at /b/meals.feature:3",
			},
		]);
	});

	it("numbers each placeholder as a tab-stop, drops a domain annotation, and leaves an exact pattern as it is", () => {
		expect(patternToSnippet("given {name} as {value}")).toBe("given ${1:name} as ${2:value}");
		expect(patternToSnippet("wait {seconds: number} seconds")).toBe("wait ${1:seconds} seconds");
		expect(patternToSnippet("click the submit button")).toBe("click the submit button");
		expect(patternToSnippet("declare( ordered)? set {domain: domain-name} as {members: set-members}"), "a hyphenated domain and an optional word").toBe(
			"declare set ${1:domain} as ${2:members}",
		);
	});
});
