import { describe, expect, it } from "vitest";
import { qualifiersReadBy } from "@haibun/core/lib/steps/derivations/qualifier-refusal.js";
import GraphSourceStepper from "./graph-source-stepper.js";

describe("shu graph source stepper qualifier readers", () => {
	it("declares signingAs on federateGraphReads", () => {
		expect(qualifiersReadBy(new GraphSourceStepper().steps.federateGraphReads)).toContain("signingAs");
	});
});
