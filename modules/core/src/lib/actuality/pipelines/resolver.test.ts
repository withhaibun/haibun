import { describe, it, test, expect } from "vitest";

import type { TExpandedFeature } from "../domains/actuality.js";
import { OK } from "../../domains/protocol.js";
import { AStepper, type CStepper } from "../../steps/domains/stepper.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import TestSteps from "../../test/TestSteps.js";
import { createSteppers } from "../../domains/util.js";
import { itemAt } from "../../domains/item-at.js";
import { lineMatchesNoStepRefusal, lineParsesToSeveralStepsRefusal, Resolver } from "./resolver.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import WayfareStepper from "../../../steps/wayfare-stepper.js";
import { getDefaultWorld } from "../../test/lib.js";
import { TEST_STEP } from "../../test/test-step.js";
import { declareSteps } from "../../steps/domains/stepper.js";
import { FEATURE_HEADING } from "../../domains/feature-headings.js";

describe("resolve steps", () => {
	it("resolves steps", () => {
		const features = asExpandedFeatures([{ path: "l1", content: "passes" }]);
		const steppers = createSteppers([TestSteps]);
		const resolver = new Resolver(steppers, []);
		const steps = resolver.resolveStepsFromFeatures(features);
		expect(steps.length).toBe(1);
	});
});

describe("validate map steps", () => {
	class TestStepper extends AStepper {
		description = "Exact, gwta and interpolated steps for resolving lines.";
		steps = declareSteps({
			exact: { description: TEST_STEP, exact: "exact1", action: async () => Promise.resolve(OK) },
			gwta: { description: TEST_STEP, gwta: "gwta(?<num>.)", action: async () => Promise.resolve(OK) },
			gwtaInterpolated: { description: TEST_STEP, gwta: "is {what}", action: async () => Promise.resolve(OK) },
		});
	}

	const getResolvedSteps = (features: TExpandedFeature[]) => {
		const steppers = createSteppers([TestStepper]);
		const resolver = new Resolver(steppers, []);
		return resolver.resolveStepsFromFeatures(features);
	};
	describe("exact", () => {
		test("exact", () => {
			const features = asExpandedFeatures([{ path: "l1", content: `exact1` }]);
			const res = getResolvedSteps(features);
			const { featureSteps } = itemAt(res, 0);
			// exact steps don't have stepValuesMap
			expect(itemAt(featureSteps, 0).action.stepValuesMap).toBeUndefined();
		});
	});
	describe("gwta regex", () => {
		test("gwta", () => {
			const features = asExpandedFeatures([{ path: "l1", content: `gwta2\ngwta3\ngwta4\ngwta5\ngwta6` }]);
			const res = getResolvedSteps(features);
			const { featureSteps } = itemAt(res, 0);
			// gwta pattern using regex groups directly uses empty stepValuesMap
			featureSteps.forEach((fs) => expect(fs.action.stepValuesMap).toEqual({}));
		});
	});
	describe("gwta interpolated", () => {
		test("gets quoted", () => {
			const features = asExpandedFeatures([{ path: "l1", content: 'is "string"' }]);
			const res = getResolvedSteps(features);
			const { featureSteps } = itemAt(res, 0);
			const sv = itemAt(featureSteps, 0).action.stepValuesMap?.["what"];
			expect(sv?.term).toEqual("string");
		});
		test("gets uri", () => {
			const features = asExpandedFeatures([{ path: "l1", content: "is http://url" }]);
			const res = getResolvedSteps(features);
			const { featureSteps } = itemAt(res, 0);
			const sv = itemAt(featureSteps, 0).action.stepValuesMap?.["what"];
			expect(sv?.term).toEqual("http://url");
		});
	});
});

describe("unique stepper", () => {
	const astep = "step";
	class UniqueStepper extends AStepper {
		description = "A unique step and a normal step with the same phrase.";
		steps = declareSteps({
			uniqueStep: { description: TEST_STEP, unique: true, gwta: astep, action: async () => Promise.resolve(OK) },
			normalStep: { description: TEST_STEP, gwta: astep, action: async () => Promise.resolve(OK) },
		});
	}
	test("uses unique step when multiple match", () => {
		const features = asExpandedFeatures([{ path: "l1", content: astep }]);
		const steppers = createSteppers([UniqueStepper]);
		const resolver = new Resolver(steppers, []);
		const steps = resolver.resolveStepsFromFeatures(features);
		expect(steps.length).toBe(1);
		expect(itemAt(steps, 0).featureSteps.length).toBe(1);
		expect(itemAt(itemAt(steps, 0).featureSteps, 0).action.stepperName).toBe("UniqueStepper");
	});
});
describe("a line the patterns of several steps match", () => {
	const action = () => Promise.resolve(OK);
	const STEPS = {
		named: { description: TEST_STEP, gwta: "{dish} of {place}", action },
		serve: { description: TEST_STEP, gwta: "serve {dish}", fallback: true, action },
		serveWarm: { description: TEST_STEP, gwta: "serve warm {dish}", fallback: true, action },
		serveTo: { description: TEST_STEP, gwta: "serve {dish} to {who}", action },
		pour: { description: TEST_STEP, gwta: "pour {drink}", action },
		pourAgain: { description: TEST_STEP, gwta: "pour {drink}", action },
	};
	class DishStepper extends AStepper {
		description = "Steps whose patterns match some of the same lines.";
		steps = declareSteps(STEPS);
	}
	class ReversedStepper extends AStepper {
		description = "The same steps in the reverse order.";
		steps = declareSteps(Object.fromEntries(Object.entries(STEPS).reverse()));
	}
	const resolved = (line: string, stepper: AStepper = new DishStepper()) => new Resolver([stepper], []).findSingleStepAction(line).actionName;

	it.each([
		{ line: "serve soup of noon", is: "serve", why: "opens with a word of the line, where another opens with a term" },
		{ line: "serve warm soup to Ada", is: "serveWarm", why: "opens with the most of the line's words, though it is a fallback" },
		{ line: "serve soup to Ada", is: "serveTo", why: "isn't a fallback" },
	])("is the step that $why, in any order of the steps: $line", ({ line, is }) => {
		expect([resolved(line), resolved(line, new ReversedStepper())]).toEqual([is, is]);
	});

	it("is refused with each step where the step closest to it reads a quote without a backslash as text, since the term could end there", () => {
		expect(resolved(String.raw`serve "a \"green\" soup to Ada"`)).toBe("serve");
		expect(() => resolved('serve warm "a" to "Ada"')).toThrow(
			lineParsesToSeveralStepsRefusal('serve warm "a" to "Ada"', ["DishStepper.serve", "DishStepper.serveWarm", "DishStepper.serveTo"]),
		);
	});

	it("is refused with each step where they are alike", () => {
		expect(() => resolved("pour tea")).toThrow(lineParsesToSeveralStepsRefusal("pour tea", ["DishStepper.pour", "DishStepper.pourAgain"]));
	});
});

describe("a line several patterns that open with the same words match", () => {
	const resolvedTo = (line: string) => {
		const { actionName, stepValuesMap } = new Resolver(createSteppers([VariablesStepper, Haibun]), []).findSingleStepAction(line);
		return [actionName, ...(stepValuesMap === undefined ? [] : Object.values(stepValuesMap).map(({ term }) => term))];
	};
	it.each([
		{ line: "given x as show vars", reads: ["givenProducts", "x", "show vars"] },
		{ line: "given x from y as 2", reads: ["given", "x from y", "2"] },
	])("ends its first term at the first words with which one of them goes on: $line", ({ line, reads }) => {
		expect(resolvedTo(line)).toEqual(reads);
	});

	it("is a step without a term where a fallback step matches the line as well", () => {
		const LAYOUT = "get graph layout";
		class LayoutStepper extends AStepper {
			description = "A step without a term, and a fallback that matches any line.";
			steps = declareSteps({
				layout: { description: TEST_STEP, gwta: LAYOUT, action: () => Promise.resolve(OK) },
				anyLine: { description: TEST_STEP, match: /^.+$/, fallback: true, action: () => Promise.resolve(OK) },
			});
		}
		expect(new Resolver([new LayoutStepper()], []).findSingleStepAction(LAYOUT).actionName).toBe("layout");
	});
});

describe("prose", () => {
	class LineStepper extends AStepper {
		description = "Steps whose phrases read like prose.";
		steps = declareSteps({
			type: { description: TEST_STEP, gwta: "type {text}", action: async () => Promise.resolve(OK) },
			layout: { description: TEST_STEP, gwta: "{mode} the graph layout", action: async () => Promise.resolve(OK) },
		});
	}
	class SpokenProse extends AStepper {
		description = "A prose step that takes each prose line.";
		steps = declareSteps({ prose: { description: TEST_STEP, prose: true, unique: true, action: async () => Promise.resolve(OK) } });
	}
	const resolvedTo = (line: string, ...steppers: CStepper[]) => {
		const { stepperName, actionName } = new Resolver(createSteppers([Haibun, ...steppers]), []).findSingleStepAction(line);
		return `${stepperName}.${actionName}`;
	};
	const PROSE = "Haibun.prose";
	const ARTICLE_SENTENCE = "A type that names a component to show itself is a view.";

	it("resolves a sentence to prose, where its words after its leading article are a step's words", () => {
		expect(resolvedTo(ARTICLE_SENTENCE, LineStepper)).toBe(PROSE);
		expect(resolvedTo("type that names a component", LineStepper)).toBe("LineStepper.type");
	});
	it("resolves a heading whose title ends with punctuation to the heading", () => {
		expect(resolvedTo("Scenario: What can I make right now?")).toBe("Haibun.scenario");
	});
	it("resolves a line that starts with a character other than a letter to a step that matches it, and to prose where the steps don't match it", () => {
		expect(resolvedTo('"flatten" the graph layout', LineStepper)).toBe("LineStepper.layout");
		expect(resolvedTo("- a list item", LineStepper)).toBe(PROSE);
	});
	it("resolves prose to the prose step that states it is unique", () => {
		expect(resolvedTo(ARTICLE_SENTENCE, SpokenProse)).toBe("SpokenProse.prose");
	});
});

describe("the steps a resolver offers", () => {
	it("are read again once a stepper adds a step, so a line resolves to a step added after the first resolution (CP7R3)", () => {
		class GrowingStepper extends AStepper {
			description = "Holds steps that a test adds after a line resolved.";
			steps: AStepper["steps"] = declareSteps({ first: { description: TEST_STEP, exact: "first step", action: async () => Promise.resolve(OK) } });
		}
		const steppers = createSteppers([GrowingStepper as CStepper]);
		const resolver = new Resolver(steppers, []);
		expect(resolver.findSingleStepAction("first step").actionName).toBe("first");
		expect(() => resolver.findSingleStepAction("added step")).toThrow(lineMatchesNoStepRefusal("added step"));
		itemAt(steppers, 0).steps.added = { description: TEST_STEP, exact: "added step", action: async () => Promise.resolve(OK) };
		expect(resolver.findSingleStepAction("added step").actionName).toBe("added");
		delete itemAt(steppers, 0).steps.added;
		expect(() => resolver.findSingleStepAction("added step"), "and a step removed doesn't resolve").toThrow(lineMatchesNoStepRefusal("added step"));
	});
});

describe("a line that applies a waypoint", () => {
	it("is recorded at its own line, and its step holds the rule stated at the waypoint's line", async () => {
		const wayfareStepper = new WayfareStepper();
		await wayfareStepper.setWorld(getDefaultWorld(), [wayfareStepper]);
		const background = { base: "", name: "kitchen", path: "/backgrounds/kitchen.feature", content: `${FEATURE_HEADING.wayfare}: Cook\nwaypoint dinner is ready` };
		const feature = itemAt(asExpandedFeatures([{ path: "/features/dinner.feature", content: "Scenario: Dinner\n\ndinner is ready" }]), 0);
		const steps = new Resolver([new Haibun(), wayfareStepper], [background]).findFeatureSteps(feature);
		const applying = itemAt(steps, steps.length - 1);
		expect(applying.source).toEqual({ path: `${feature.base}/features/dinner.feature`, lineNumber: 3 });
		expect(applying.action.step.rule?.source).toEqual({ path: "/backgrounds/kitchen.feature", lineNumber: 2 });
	});
});
