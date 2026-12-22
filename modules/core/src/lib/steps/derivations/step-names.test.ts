import { describe, expect, it } from "vitest";
import { stepsByName } from "./step-names.js";

describe("the step a name names among the steps of several steppers", () => {
	const read = (stepperName: string, more: { fallback?: boolean; precludes?: string[] } = {}) => ({ method: `${stepperName}-read`, stepperName, stepName: "read", ...more });
	const core = read("Core", { fallback: true });

	it.each([
		{ what: "the step that precludes the other", takes: read("Application", { fallback: true, precludes: ["Core.read"] }) },
		{ what: "the step that isn't a fallback", takes: read("Application") },
	])("is $what, whichever is listed first, and each method names its own step", ({ takes }) => {
		for (const steps of [
			[takes, core],
			[core, takes],
		]) {
			const named = stepsByName(steps);
			expect(named.get("read")).toBe(takes);
			expect(named.get(core.method)).toBe(core);
			expect(named.get(takes.method)).toBe(takes);
		}
	});

	it("is the first of two steps that are alike", () => {
		const other = read("Other", { fallback: true });
		expect(stepsByName([core, other]).get("read")).toBe(core);
	});
});
