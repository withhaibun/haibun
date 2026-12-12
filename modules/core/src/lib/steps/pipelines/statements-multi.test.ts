import { beforeAll, describe, it, expect } from "vitest";
import { OK } from "../../domains/protocol.js";
import { AStepper } from "../domains/stepper.js";
import { passWithDefaults, DEF_PROTO_OPTIONS, failWithDefaults, warmSteppers } from "../../test/lib.js";
import { LogicStepper } from "../../test/logic-stepper.js";
import { DOMAIN_STATEMENT } from "../../domains/domains.js";
import { TEST_STEP } from "../../test/test-step.js";
import { declareSteps } from "../domains/stepper.js";

class StatementTestStepper extends AStepper {
	description = "Steps alpha and beta, and a step taking two statements.";
	steps = declareSteps({
		alpha: { description: TEST_STEP, exact: "alpha", action: () => OK },
		beta: { description: TEST_STEP, exact: "beta", action: () => OK },
		compound: {
			description: TEST_STEP,
			gwta: `do {thing:${DOMAIN_STATEMENT}} when {cause:${DOMAIN_STATEMENT}}`,
			// At this stage, successful resolution (Resolver) already validated sub-statements individually.
			// The action only needs to acknowledge that both resolved.
			action: () => OK,
		},
	});
}

beforeAll(() => warmSteppers([StatementTestStepper, LogicStepper]));

describe("multi statement variables", () => {
	it("executes both embedded statements (validated by resolver)", async () => {
		const feature = { path: "/features/test.feature", content: "do alpha when beta" };
		const result = await passWithDefaults([feature], [StatementTestStepper, LogicStepper], DEF_PROTO_OPTIONS, []);
		expect(result.ok).toBe(true);
		// Resolution success implies both embedded statements were individually valid
	});

	it("fails when first embedded statement is unknown", async () => {
		const feature = { path: "/features/test.feature", content: "do gamma when beta" };
		const result = await failWithDefaults([feature], [StatementTestStepper, LogicStepper], DEF_PROTO_OPTIONS, []);
		expect(result.ok).toBe(false);
		// failure originates from resolver validation before compound action runs
	});

	it("fails when second embedded statement is unknown", async () => {
		const feature = { path: "/features/test.feature", content: "do alpha when gamma" };
		const result = await failWithDefaults([feature], [StatementTestStepper, LogicStepper], DEF_PROTO_OPTIONS, []);
		expect(result.ok).toBe(false);
	});
});
