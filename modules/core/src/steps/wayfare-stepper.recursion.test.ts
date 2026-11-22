import { describe, it, expect } from "vitest";

import { passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import Haibun from "./haibun-stepper.js";
import VariablesSteppers from "./variables-stepper.js";
import ActivitiesStepper from "./wayfare-stepper.js";
import { DEF_PROTO_OPTIONS } from "../lib/test/lib.js";
import { FEATURE_HEADING } from "../lib/domains/feature-headings.js";

describe("Activities recursion test", () => {
	it("should not infinitely recurse when activity includes waypoint", async () => {
		const background = {
			path: "/backgrounds/test.feature",
			content: `
${FEATURE_HEADING.wayfare}: Setup
set counter as number to 0
waypoint Setup complete with variable counter is 0
`,
		};

		const feature = {
			path: "/features/test.feature",
			content: `
Feature: Test recursion
Scenario: Ensure setup
ensure Setup complete
variable counter is 0
`,
		};

		const result = await passWithDefaults([feature], [ActivitiesStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);

		expect(result.ok).toBe(true);
	});
});
