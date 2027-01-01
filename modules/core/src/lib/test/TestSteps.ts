import { AStepper } from "../steps/domains/stepper.js";
import { Access } from "../domains/access-levels.js";
import { actionOK, actionRefuted } from "../domains/util.js";
import { TEST_STEP } from "./test-step.js";
import { declareSteps } from "../steps/domains/stepper.js";

/** The reason the `fails` step returns, a read whose check finds that its statement is false. */
export const FAILS_STEP_MESSAGE = "test fail";

const TestSteps = class TestSteps extends AStepper {
	description = "Steps that pass, fail or throw, for tests of how a run treats each outcome.";
	steps = declareSteps({
		fails: {
			description: TEST_STEP,
			gwta: "fails",
			refutedByRead: true,
			contract: {},
			readsAt: Access.unrestricted,
			action: async () => Promise.resolve(actionRefuted(FAILS_STEP_MESSAGE)),
		},
		test: { description: TEST_STEP, exact: "have a test", action: async () => Promise.resolve(actionOK()) },
		passes: { description: TEST_STEP, exact: "passes", action: async () => Promise.resolve(actionOK()) },
		throws: {
			description: TEST_STEP,
			gwta: "throw an exception",
			action: () => {
				throw Error(`<Thrown for test case>`);
			},
		},
	});
};

export default TestSteps;
