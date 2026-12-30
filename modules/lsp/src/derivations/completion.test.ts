import { describe, it, expect } from "vitest";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { ENTRY_KIND } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { buildStepRegistry } from "@haibun/core/lib/step-registry.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { completionItemOf } from "./completion.js";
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

const completions = () => [...buildStepRegistry([new SampleStepper()], getDefaultWorld()).values()].map((tool) => completionItemOf(tool.descriptor));

describe("LSP completion", () => {
	it("offers each step of actuality by its pattern, as a snippet, with its stepper and step", () => {
		expect(completions().map((item) => item.label)).toEqual(["navigate to {url}", "given {name} as {value}", "wait {seconds: number} seconds", "click the submit button"]);
		expect(completions()[0]).toMatchObject({ insertText: "navigate to ${1:url}", insertTextFormat: 2, detail: "From SampleStepper", documentation: "Internal Name: navigateTo" });
	});

	it("offers a waypoint by its outcome, marked with its description as a waypoint with its library", () => {
		const step = itemAt([...buildStepRegistry([new SampleStepper()], getDefaultWorld()).values()], 0).descriptor;
		const waypoint = { ...step, kind: ENTRY_KIND.waypoint, pattern: "{m:meal} is ready", description: "Cook a meal", library: "/b/meals.feature", stepName: "mMealIsReady" };
		expect(completionItemOf(waypoint)).toEqual({
			label: "{m:meal} is ready",
			kind: 15,
			insertText: "${1:m} is ready",
			insertTextFormat: 2,
			detail: "Cook a meal · waypoint · /b/meals.feature",
			documentation: "Internal Name: mMealIsReady",
		});
	});
});
