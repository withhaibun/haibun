import { describe, expect, it } from "vitest";
import { qualifiersReadBy } from "@haibun/core/lib/steps/derivations/qualifier-refusal.js";
import InstanceStepper from "./instance-stepper.js";

describe("instance stepper qualifier readers", () => {
	it("declares signingAs on reachInstance", () => {
		expect(qualifiersReadBy(new InstanceStepper().steps.reachInstance)).toContain("signingAs");
	});
});
