import { describe, expect, it } from "vitest";
import { qualifiersReadBy } from "@haibun/core/lib/steps/derivations/qualifier-refusal.js";
import A11yStepper from "./a11y-axe-stepper.js";

describe("web accessibility axe stepper qualifier readers", () => {
	it("declares atAccess and atStore on checkA11yRuntime", () => {
		expect(qualifiersReadBy(new A11yStepper().steps.checkA11yRuntime)).toEqual(expect.arrayContaining(["atAccess", "atStore"]));
	});
});
