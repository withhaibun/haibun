import { OPTION_CATEGORY } from "../domains/base-options.js";
import { AStepper, type IHasCycles, type IHasOptions, type IStepperCycles } from "../steps/domains/stepper.js";
import { actionOKWithProducts, getStepperOption } from "../domains/util.js";
import { READS_NOTHING_ITSELF } from "../domains/actions.js";
import * as z from "zod";
import { TEST_STEP } from "./test-step.js";
import { declareSteps } from "../steps/domains/stepper.js";
import { declareDomain } from "../domains/declared-at.js";

const TestOptionResultSchema = z.object({ summary: z.string() });
const DOMAIN_TEST_OPTION_RESULT = "test-option-result";

export const TestStepsWithOptions = class TestStepsWithOptions extends AStepper implements IHasOptions, IHasCycles {
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [declareDomain({ selectors: [DOMAIN_TEST_OPTION_RESULT], schema: TestOptionResultSchema, description: "That a step read its stepper's option" })],
		}),
	};
	options = { EXISTS: { base: OPTION_CATEGORY.run, desc: "option exists", parse: () => ({ result: 42 }) } };
	description = "Steps that read a stepper option, for tests of how a run passes options to a stepper.";
	steps = declareSteps({
		test: {
			capability: READS_NOTHING_ITSELF,
			description: TEST_STEP,
			exact: "have a stepper option",
			contract: { products: DOMAIN_TEST_OPTION_RESULT },
			action: () => {
				const _res = getStepperOption(this, "EXISTS", this.getWorld());
				return Promise.resolve(actionOKWithProducts({ summary: "options" }));
			},
		},
	});
};

export default TestStepsWithOptions;
