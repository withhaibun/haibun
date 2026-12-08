import { describe, it, expect } from "vitest";
import { gatedRules } from "./waypoint-gate.js";
import type { TFeatureStep } from "../../steps/domains/stepper.js";

const rule = (outcome: string, over: Record<string, unknown> = {}) => ({ outcome, pattern: outcome, proof: [{}], wayfare: [], ...over });
const applying = (stated: Record<string, unknown>) => ({ in: `ensure ${stated.outcome}`, seqPath: [0, 1], action: { step: { rule: stated } } }) as unknown as TFeatureStep;

describe("the rules a feature's gate reads", () => {
	it("states no rule for a feature that applies no waypoint", () => {
		expect(gatedRules([])).toEqual([]);
	});
	it("reads a rule stated outside the feature once, however many lines apply it", () => {
		const stated = rule("Outside");
		expect(gatedRules([applying(stated), applying(stated)])).toEqual([stated]);
	});
	it("doesn't read a rule whose outcome takes an argument", () => {
		expect(gatedRules([applying(rule("{item} is ready", { pattern: "{item} is ready" }))])).toEqual([]);
	});
	it("doesn't read a rule that a feature states in itself, one with a wayfare, or one with no proof", () => {
		const steps = [rule("In feature", { scope: "/f.feature" }), rule("With wayfare", { wayfare: [{}] }), rule("No proof", { proof: [] })].map(applying);
		expect(gatedRules(steps)).toEqual([]);
	});
});
