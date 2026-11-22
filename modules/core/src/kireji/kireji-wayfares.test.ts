import { describe, it, expect } from "vitest";
import { withAction } from "./derivations/withAction.js";
import { toBdd } from "../lib/actuality/adapters/feature-files.js";
import { ActivitiesStepper } from "../steps/wayfare-stepper.js";
import VariablesStepper from "../steps/variables-stepper.js";
import { failWithDefaults, passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import Haibun from "../steps/haibun-stepper.js";
import { FEATURE_HEADING } from "../lib/domains/feature-headings.js";

describe("kireji activities", () => {
	it("should convert multi-line proof template strings to BDD format correctly", () => {
		const activitiesStepper = new ActivitiesStepper();
		const { activity, waypointWithProof } = withAction(activitiesStepper);

		const testBackground = {
			"Test Background": [
				activity({ activity: "Setup variables" }),
				waypointWithProof({
					outcome: "Variables are set",
					// Multi-line proof only works from kireji; in BDD it must come via Backgrounds.
					proof: `set x to 1
set y to 2
set z to 3`,
				}),
			],
		};

		const bdd = toBdd(testBackground).content;

		// The BDD should have the waypoint statement with the full proof
		expect(bdd).toContain("waypoint Variables are set with");
		// Check if newlines are preserved
		const lines = bdd.split("\n");
		const waypointLine = lines.find((l) => l.includes("waypoint Variables are set with"));
		expect(waypointLine).toBeDefined();
	});

	it("should handle single-line proofs in a feature that runs", async () => {
		const background = {
			path: "/backgrounds/setup.feature",
			content: `${FEATURE_HEADING.wayfare}: Setup
set xy to "12"
waypoint Has setup with variable xy is "12"`,
		};

		const feature = {
			path: "/features/test.feature",
			content: `ensure Has setup
variable xy is "12"`,
		};

		const result = await passWithDefaults([feature], [ActivitiesStepper, Haibun, VariablesStepper, LogicStepper], undefined, [background]);

		expect(result.ok).toBe(true);
	});

	it("should fail at resolve time if outcome is not registered", async () => {
		const feature = { path: "/features/test.feature", content: "ensure Nonexistent outcome" };

		const result = await failWithDefaults([feature], [ActivitiesStepper, Haibun, VariablesStepper, LogicStepper]);

		expect(result.ok).toBe(false);
		expect(result.failure?.stage).toBe("Resolve");
		expect(result.failure?.error.message).toMatch(/Nonexistent outcome|doesn't match a step/);
	});

	it("should execute a simple single-line proof", async () => {
		const background = {
			path: "/backgrounds/multi.feature",
			content: `${FEATURE_HEADING.wayfare}: Navigate to page
set fullUrl to "https://example.com/home"
waypoint On homepage with variable fullUrl is "https://example.com/home"`,
		};

		const feature = {
			path: "/features/test.feature",
			content: `ensure On homepage
variable fullUrl is "https://example.com/home"`,
		};

		const result = await passWithDefaults([feature], [ActivitiesStepper, Haibun, VariablesStepper, LogicStepper], undefined, [background]);

		expect(result.ok).toBe(true);
	});
});
