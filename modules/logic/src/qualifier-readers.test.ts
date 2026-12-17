import { describe, expect, it } from "vitest";
import { qualifiersReadBy } from "@haibun/core/lib/steps/derivations/qualifier-refusal.js";
import LogicStepper from "./logic-stepper.js";

describe("logic stepper qualifier readers", () => {
	const steps = new LogicStepper().steps;

	it("declares asOf on unification reads", () => {
		expect(qualifiersReadBy(steps.showUnification)).toEqual(expect.arrayContaining(["asOf", "atStore"]));
	});
});
