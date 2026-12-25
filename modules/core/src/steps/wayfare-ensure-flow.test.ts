import { describe, it, expect } from "vitest";
import { failWithDefaults, passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import Haibun from "./haibun-stepper.js";
import VariablesSteppers from "./variables-stepper.js";
import WayfareStepper from "./wayfare-stepper.js";
import { DEF_PROTO_OPTIONS } from "../lib/test/lib.js";
import { FEATURE_HEADING } from "../lib/domains/feature-headings.js";

describe("Wayfares ensure flow", () => {
	it("should execute wayfare then verify proof when proof initially fails", async () => {
		const background = {
			path: "/backgrounds/test.feature",
			content: `
${FEATURE_HEADING.wayfare}: Set up Wikipedia
given enWikipedia as "https://en.wikipedia.org/wiki/"
given haibunUrl as "https://en.wikipedia.org/wiki/Haibun"
waypoint Knows about Wikipedia with variable "enWikipedia" exists
`,
		};

		const feature = {
			path: "/features/test.feature",
			content: `Feature: Test ensure flow

This test checks the order of the ensure step.
1. A feature line calls ensure X.
2. Ensure runs the proof. The step passes where the proof passes.
3. Ensure runs the wayfare where the proof fails. The wayfare doesn't include the waypoint line.
4. Ensure runs the proof again.
5. The step passes where the second proof passes. It fails otherwise.

The expected order follows.
- ensure Knows about Wikipedia.
- The proof "variable enWikipedia exists" fails, since enWikipedia isn't set.
- Ensure runs the wayfare.
  - given enWikipedia as "https://en.wikipedia.org/wiki/".
  - given haibunUrl as "https://en.wikipedia.org/wiki/Haibun".
  - The wayfare excludes the waypoint line, so ensure doesn't recurse.
- The proof "variable enWikipedia exists" passes, since the wayfare set enWikipedia.
- The step passes.

Scenario: Ensure executes wayfare when proof fails
ensure Knows about Wikipedia
variable enWikipedia is "https://en.wikipedia.org/wiki/"
variable haibunUrl is "https://en.wikipedia.org/wiki/Haibun"
`,
		};

		const result = await passWithDefaults([feature], [WayfareStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);

		expect(result.ok).toBe(true);
	});

	it("should skip wayfare when proof already passes", async () => {
		const background = {
			path: "/backgrounds/test.feature",
			content: `
${FEATURE_HEADING.wayfare}: Set up Wikipedia
given enWikipedia as "https://en.wikipedia.org/wiki/"
given counter as "0"
waypoint Knows about Wikipedia with variable enWikipedia exists
`,
		};

		const feature = {
			path: "/features/test.feature",
			content: `
Feature: Test ensure flow
Scenario: Ensure skips wayfare when proof passes
given enWikipedia as "https://already-set.com/"
ensure Knows about Wikipedia
`,
		};

		const result = await passWithDefaults([feature], [WayfareStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);

		expect(result.ok).toBe(true);
	});

	it("should fail if proof fails after the wayfare runs", async () => {
		const background = {
			path: "/backgrounds/test.feature",
			content: `
${FEATURE_HEADING.wayfare}: Broken setup
given wrongVariable as "something"
waypoint Needs correct variable with variable correctVariable exists
`,
		};

		const feature = {
			path: "/features/test.feature",
			content: `
Feature: Test ensure flow
Scenario: Ensure fails when proof still fails after wayfare
ensure Needs correct variable
`,
		};

		const result = await failWithDefaults([feature], [WayfareStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);

		expect(result.ok).toBe(false);
	});

	it("should not recurse when the wayfare doesn't include the waypoint line", async () => {
		// A waypoint's wayfare excludes its waypoint line, so ensure doesn't recurse.
		const background = {
			path: "/backgrounds/test.feature",
			content: `
${FEATURE_HEADING.wayfare}: Knows about Wikipedia
given enWikipedia as "https://en.wikipedia.org/wiki/"
given haibunUrl as "https://en.wikipedia.org/wiki/Haibun"
waypoint Knows about Wikipedia with variable enWikipedia exists
`,
		};

		const feature = {
			path: "/features/test.feature",
			content: `
Feature: Test that ensure doesn't recurse
Scenario: Ensure does not recurse infinitely
ensure Knows about Wikipedia
`,
		};

		const result = await passWithDefaults([feature], [WayfareStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);
		expect(result.ok).toBe(true);
		expect(result.world.runtime.exhaustionError).toBeUndefined();
	});
});
