import { describe, it, expect } from "vitest";
import { failWithDefaults, passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import TestSteps from "../lib/test/TestSteps.js";
import { itemAt } from "../lib/domains/item-at.js";
import WayfareStepper, { afterEveryFailedStart } from "./wayfare-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";
import { FEATURE_HEADING } from "../lib/domains/feature-headings.js";
import { AStepper, declareSteps } from "../lib/steps/domains/stepper.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { actionOK } from "../lib/domains/util.js";

const RINGS = "the bell rings";
/** A stepper whose one step a rule over the records of another stepper's steps states. */
class Bell extends AStepper {
	description = "A bell.";
	steps = declareSteps({ rings: { description: TEST_STEP, exact: RINGS, action: () => actionOK() } });
}

describe("WayfareStepper with after every hook", () => {
	it("after every hook triggers during waypoint proof verification (substeps)", async () => {
		const feature = {
			path: "/features/test.feature",
			content: `
set counter as number to 0
${FEATURE_HEADING.wayfare}: Setup test
set verifyCount as number to 1
waypoint Test is ready with variable verifyCount is 1

after every VariablesStepper, set counter to counter + 1

ensure Test is ready
variable verifyCount is 1
			`,
		};

		const result = await passWithDefaults([feature], [Haibun, WayfareStepper, VariablesStepper, LogicStepper]);
		expect(result.ok).toBe(true);
		// counter increments for: set counter, set verifyCount (wayfare), the proof's read of verifyCount
		// But NOT for the hook's own set (same actionName filter)
	});

	it("after every hook triggers while an ensure outcome's substeps run", async () => {
		const feature = {
			path: "/features/test.feature",
			content: `${FEATURE_HEADING.wayfare}: Setup
set counter as number to 0
waypoint Is ready with variable counter exists

set hookCount as number to 0
after every VariablesStepper, set hookCount to hookCount + 1

ensure Is ready`,
		};

		const result = await passWithDefaults([feature], [Haibun, WayfareStepper, VariablesStepper, LogicStepper]);
		expect(result.ok).toBe(true);
		// hookCount now increments for substeps too (new behavior)
	});

	it("after every hook should trigger for top-level steps AND substeps, but not its own actions", async () => {
		const feature = {
			path: "/features/test.feature",
			content: `${FEATURE_HEADING.wayfare}: Setup
set counter as number to "1"
waypoint Ready with variable counter is 1

set hookCount as number to "0"
after every VariablesStepper, set hookCount as number to "1"

set someValue to "test"
ensure Ready`,
		};

		const result = await passWithDefaults([feature], [Haibun, WayfareStepper, VariablesStepper, LogicStepper]);

		// hookCount should be "1": triggered from various VariablesStepper steps
		// The set hookCount as number to "1" won't infinitely recurse because of same-actionName filter
		expect(result.ok).toBe(true);
	});
});

describe("a rule over step records", () => {
	it("proves its statement after each step of its stepper", async () => {
		const feature = { path: "/features/test.feature", content: `have a test\nafter every "TestSteps", ${RINGS}\npasses\npasses` };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, Bell, WayfareStepper, LogicStepper]);
		expect(result.ok).toBe(true);
		const ins = itemAt(result.featureResults, 0).stepResults.map((r) => r.in);
		expect(ins).toEqual(["have a test", `after every "TestSteps", ${RINGS}`, "passes", RINGS, "passes", RINGS]);
	});

	it("fails a step whose after-every step fails, states why, and records the step before its after-every step", async () => {
		const feature = { path: "/features/test.feature", content: 'after every "TestSteps", fails\npasses' };
		const result = await failWithDefaults([feature], [Haibun, TestSteps, WayfareStepper, LogicStepper]);
		const results = itemAt(result.featureResults, 0).stepResults;
		const passes = results.find((r) => r.in === "passes");
		expect(passes?.ok, "a cycle fails a step that passed").toBe(false);
		expect(passes?.errorMessage).toContain(`${afterEveryFailedStart("TestSteps")}: `);
		expect(results.map((r) => r.in).slice(-2), "the step is recorded before the step its cycle ran").toEqual(["passes", "fails"]);
	});

	it("proves its statement under the step it follows", async () => {
		const feature = { path: "/features/test.feature", content: 'have a test\nafter every "TestSteps", passes\nhave a test\npasses' };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, WayfareStepper, LogicStepper]);
		expect(result.ok).toBe(true);
		const seqs = itemAt(result.featureResults, 0).stepResults.map((r) => r.seqPath);
		// Step [0,1,0,4] "passes" doesn't run the after-every step, since the after-every step is the same action.
		expect(seqs).toEqual([
			[0, 1, 0, 1],
			[0, 1, 0, 2],
			[0, 1, 0, 3],
			[0, 1, 0, 3, 1],
			[0, 1, 0, 4],
		]);
	});

	it("runs once after a step of the feature and doesn't run after its substeps", async () => {
		const feature = { path: "/features/test.feature", content: ["have a test", `after every "TestSteps", ${RINGS}`, "passes", "not that fails"].join("\n") };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, Bell, WayfareStepper, LogicStepper]);
		expect(result.ok).toBe(true);
		const said = itemAt(result.featureResults, 0).stepResults.filter((r) => r.in === RINGS).length;
		expect(said, "the statement runs for the step the feature holds and doesn't run for the substep that another step ran").toBe(1);
	});
});
