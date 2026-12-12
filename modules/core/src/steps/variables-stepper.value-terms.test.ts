import { beforeAll, describe, it, expect } from "vitest";
import { failWithDefaults, passWithDefaults, warmPipeline } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";

const steppers = [VariablesStepper, Haibun, LogicStepper];
const featureOf = (content: string) => ({ path: "/features/value-terms.feature", content });
/** The refusal of the feature `content` states. */
const refusalOf = async (content: string): Promise<string | undefined> => (await failWithDefaults([featureOf(content)], steppers)).failure?.error?.message;

beforeAll(warmPipeline);

describe("set's value terms", () => {
	it("sets a variable to the next member of its ordered set, staying at the last member", async () => {
		const res = await passWithDefaults(
			[
				featureOf(`ordered set of test_stage is ["alpha" "beta" "gamma"]
set stage as test_stage to "alpha"
set stage to the value after stage
variable stage is "beta"
set stage to the value after stage
variable stage is "gamma"
set stage to the value after stage
variable stage is "gamma"`),
			],
			steppers,
		);
		expect(res.ok).toBe(true);
	});

	it("sets a variable to a sum or a difference of numbers and variables, reading a dot path and keeping the variable's domain", async () => {
		const res = await passWithDefaults(
			[
				featureOf(`set counter as number to 0
set counter to counter + 1
set counter to counter + 1
variable counter is 2
set step to 3
set counter to counter - step
variable counter is -1
set bound to counter + step + 2
variable bound is "4"`),
			],
			steppers,
		);
		expect(res.ok).toBe(true);
		expect(await res.world.shared.get("counter")).toBe(-1);
	});

	it("keeps a quoted value as the text it states", async () => {
		const res = await passWithDefaults([featureOf(`set sum to "counter + 1"\nvariable sum is "counter + 1"`)], steppers);
		expect(res.ok).toBe(true);
	});

	it("refuses a term that reads a variable that isn't set", async () => {
		expect(await refusalOf("set counter to counter + 1")).toContain("counter isn't set; set it before this step reads it");
		expect(await refusalOf(`ordered set of test_stage is ["alpha" "beta"]\nset stage to the value after stage`)).toContain("stage isn't set");
	});

	it("refuses a sum of a value that isn't a number", async () => {
		expect(await refusalOf(`set word to "many"\nset word to word + 1`)).toContain(`word holds "many", which isn't a number`);
	});

	it("refuses the value after a value that isn't a member of an ordered set", async () => {
		expect(await refusalOf(`set word to "many"\nset word to the value after word`)).toContain("which isn't an ordered set");
	});
});
