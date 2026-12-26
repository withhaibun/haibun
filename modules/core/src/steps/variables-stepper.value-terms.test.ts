import { beforeAll, describe, it, expect } from "vitest";
import { failWithDefaults, passWithDefaults, warmPipeline } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import VariablesStepper, { statementFailedRefusal, variableUnsetEnvRefusal, withoutProductsRefusal } from "./variables-stepper.js";
import { unsetOperandRefusal } from "../lib/steps/pipelines/binding-values.js";
import Haibun from "./haibun-stepper.js";

const steppers = [VariablesStepper, Haibun, LogicStepper];
const featureOf = (content: string) => ({ path: "/features/value-terms.feature", content });
/** The refusal of the feature `content` states. */
const refusalOf = async (content: string): Promise<string | undefined> => (await failWithDefaults([featureOf(content)], steppers)).failure?.error.message;

beforeAll(warmPipeline);

describe("a value computed from others", () => {
	it("is the next member of a value's ordered set, and the last member where none follows", async () => {
		const res = await passWithDefaults(
			[
				featureOf(`declare ordered set test_stage as "alpha" and "beta" and "gamma"
given stage as test_stage:"alpha"
given second as the value after stage
variable second is "beta"
given third as the value after second
variable third is "gamma"
given last as the value after third
variable last is "gamma"`),
			],
			steppers,
		);
		expect(res.ok).toBe(true);
	});

	it("is a sum or a difference of numbers and names, a path among them, computed from left to right", async () => {
		const res = await passWithDefaults(
			[
				featureOf(`given counter as 0
given next as counter + 1
variable next is 1
given read as {"total": 3}
given below as next - read.total
variable below is -2
given bound as below + read.total + 2
variable bound is 3`),
			],
			steppers,
		);
		expect(res.ok).toBe(true);
		expect(await res.world.shared.get("below")).toBe(-2);
	});

	it("reads the value its own name has where a scenario binds the name again", async () => {
		expect((await passWithDefaults([featureOf(`given counter as 1\nScenario: Next\ngiven counter as counter + 1\nvariable counter is 2`)], steppers)).ok).toBe(true);
	});

	it("keeps a quoted value as the text it states", async () => {
		const res = await passWithDefaults([featureOf(`given sum as "counter + 1"\nvariable sum is "counter + 1"`)], steppers);
		expect(res.ok).toBe(true);
	});

	it("is refused where a name it reads isn't set", async () => {
		expect(await refusalOf("given counter as counter + 1")).toContain(unsetOperandRefusal("counter isn't set"));
		expect(await refusalOf("given stage as the value after stage")).toContain(unsetOperandRefusal("stage isn't set"));
	});

	it.each(["many", "", " ", "0x10"])("is refused where a value it adds isn't a number: %j", async (word) => {
		expect(await refusalOf(`given word as "${word}"\ngiven sum as word + 1`)).toContain(`word holds "${word}", which isn't a number`);
	});

	it("is refused after a value that isn't a member of an ordered set", async () => {
		expect(await refusalOf(`given word as "many"\ngiven after word as the value after word`)).toContain("which isn't an ordered set");
	});
});

describe("the products of a statement", () => {
	it("aren't bound where the statement fails, which the refusal states with its reason", async () => {
		expect(await refusalOf("given probe as variable unset probe exists")).toBe(statementFailedRefusal("probe", variableUnsetEnvRefusal("unset probe")));
	});

	it("aren't bound where the statement returns none", async () => {
		expect(await refusalOf('given probe as matches "a" with "a"')).toBe(withoutProductsRefusal("probe"));
	});
});
