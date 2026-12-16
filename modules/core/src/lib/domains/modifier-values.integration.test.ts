import { describe, expect, it } from "vitest";
import { AStepper, declareSteps } from "../steps/domains/stepper.js";
import { OK } from "./protocol.js";
import { REFUSAL_CAUSE } from "./refusal-terms.js";
import { MODIFIER, MODIFIER_USE, withModifiers } from "./modifiers.js";
import { REASON_MAX_LENGTH } from "./value-schemas.js";
import { failWithDefaults, passWithDefaults } from "../test/lib.js";
import Haibun from "../../steps/haibun-stepper.js";
import VariablesStepper from "../../steps/variables-stepper.js";

/** What the probe step received on each call, which a test reads after its lines ran. */
const received: { reason: string; instance?: string }[] = [];

/** A step that ends with a required reason and an instance address a line may leave out, and records what it was called with. */
class ProbeStepper extends AStepper {
	description = "A step that records the modifiers' values it received";
	steps = declareSteps({
		probe: {
			gwta: withModifiers("probe notes", { because: MODIFIER_USE.required, at: MODIFIER_USE.optional }),
			description: "Records the reason and the instance it was called with",
			action: ({ reason, instance }) => {
				received.push({ reason, instance });
				return OK;
			},
		},
	});
}

const STEPPERS = [Haibun, VariablesStepper, ProbeStepper];
const INVALID_REASON = { ok: false, refused: { cause: REFUSAL_CAUSE.invalid, field: MODIFIER.because.slot } };
const OTHER_INSTANCE = "https://other.example";
/** A value that ends a quoted reason and states the next modifier, where a line's text is read with the value written into it. */
const CLOSING = `done" at "${OTHER_INSTANCE}`;
const lastStep = (ran: Awaited<ReturnType<typeof failWithDefaults>>) => ran.featureResults[0]?.stepResults.at(-1);

describe("a modifier's value that a variable states", () => {
	it("is the variable's value, where the modifier's domain admits it", async () => {
		received.length = 0;
		const ran = await passWithDefaults('set why to "its key was revoked"\nprobe notes because `why`', STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		expect(received).toEqual([{ reason: "its key was revoked", instance: undefined }]);
	});

	it.each([
		["a backticked variable", "probe notes because `why`"],
		["a bare variable", "probe notes because why"],
		["a variable written into a quoted value", 'probe notes because "{why}"'],
	])("is refused by the modifier's domain before the step acts, as %s whose value the domain refuses", async (_form, line) => {
		received.length = 0;
		const ran = await failWithDefaults(`set why to "${"a".repeat(REASON_MAX_LENGTH + 1)}"\n${line}`, STEPPERS);
		expect(lastStep(ran)).toMatchObject(INVALID_REASON);
		expect(received).toEqual([]);
	});

	it.each([
		["a backticked variable", "probe notes because `why`"],
		["a variable written into a quoted value", 'probe notes because "{why}"'],
	])("states no other modifier, as %s whose value ends a quoted value and names one", async (_form, line) => {
		received.length = 0;
		const ran = await failWithDefaults(`set why to ${JSON.stringify(CLOSING)}\n${line}`, STEPPERS);
		expect(lastStep(ran)).toMatchObject(INVALID_REASON);
		expect(received).toEqual([]);
	});

	it("isn't written into a quoted value that holds words beside the variable's name, so the value's text is never read as a line's", async () => {
		received.length = 0;
		const ran = await passWithDefaults(`set why to ${JSON.stringify(CLOSING)}\nprobe notes because "it is {why}"`, STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		expect(received).toEqual([{ reason: "it is {why}", instance: undefined }]);
	});
});
