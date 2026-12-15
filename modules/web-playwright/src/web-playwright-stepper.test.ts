import { describe, it, expect } from "vitest";

import { createSteppers } from "@haibun/core/lib/domains/util.js";
import { Resolver } from "@haibun/core/phases/Resolver.js";
import { asExpandedFeatures } from "@haibun/core/lib/test/resolver-features.js";
import WebPlaywright from "./web-playwright-stepper.js";
import { CLICK_MODE, DOMAIN_CLICK_MODE } from "./domains/web-playwright.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";

describe("click", () => {
	it("click", async () => {
		const features = asExpandedFeatures([{ path: "l1", content: 'click "Foo"' }]);
		const steppers = createSteppers([WebPlaywright]);
		const resolver = new Resolver(steppers, []);
		const steps = await resolver.resolveStepsFromFeatures(features);
		expect(itemAt(itemAt(steps, 0).featureSteps, 0).action.actionName).toBe("click");
	});
});
describe("a click's mode", () => {
	it("is one value of the click step, whose double click selects a word", async () => {
		const features = asExpandedFeatures([{ path: "l1", content: `click "Foo" using ${CLICK_MODE.double}\nclick "Foo" using ${CLICK_MODE.accessibility}` }]);
		const steppers = createSteppers([WebPlaywright]);
		const resolver = new Resolver(steppers, []);
		const steps = await resolver.resolveStepsFromFeatures(features);
		const actions = itemAt(steps, 0).featureSteps.map(({ action }) => action);
		expect(
			actions.map(({ actionName }) => actionName),
			"every mode is the click step's own",
		).toEqual(["click", "click"]);
		expect(
			actions.map(({ stepValuesMap }) => stepValuesMap?.mode),
			"each mode reads as the click mode's own value",
		).toEqual([
			{ term: CLICK_MODE.double, domain: DOMAIN_CLICK_MODE, origin: "defined" },
			{ term: CLICK_MODE.accessibility, domain: DOMAIN_CLICK_MODE, origin: "defined" },
		]);
	});
});
describe("clickBy", () => {
	it("clickBy placeholder", async () => {
		const features = asExpandedFeatures([{ path: "l1", content: 'click "Search authorities" by "placeholder"' }]);
		const steppers = createSteppers([WebPlaywright]);
		const resolver = new Resolver(steppers, []);
		const steps = await resolver.resolveStepsFromFeatures(features);
		expect(itemAt(itemAt(steps, 0).featureSteps, 0).action.actionName).toBe("clickBy");
	});
});
describe("requestsMatching", () => {
	it("resolves blocking and allowing a URL glob", async () => {
		const features = asExpandedFeatures([{ path: "l1", content: 'requests matching "**/rpc/**" are "blocked"\nrequests matching "**/rpc/**" are "allowed"' }]);
		const steppers = createSteppers([WebPlaywright]);
		const resolver = new Resolver(steppers, []);
		const steps = await resolver.resolveStepsFromFeatures(features);
		expect(itemAt(steps, 0).featureSteps.map((f) => f.action.actionName)).toEqual(["requestsMatching", "requestsMatching"]);
	});
});
