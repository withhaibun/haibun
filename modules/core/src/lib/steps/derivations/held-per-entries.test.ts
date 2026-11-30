/**
 * A held derivation runs again where its source holds another entry, and reads the held value otherwise (CP7R3).
 */
import { describe, expect, it } from "vitest";
import { heldPerEntries, heldPerSteps, recordEntries } from "./held-per-entries.js";
import { AStepper, declareSteps, type TStepperSteps } from "../domains/stepper.js";
import { OK } from "../../domains/protocol.js";
import { TEST_STEP } from "../../test/test-step.js";

describe("a derivation held per entries", () => {
	const counting = () => {
		let derivations = 0;
		const derive = heldPerEntries(recordEntries, (record: Record<string, unknown>) => ({ derivation: ++derivations, keys: Object.keys(record) }));
		return { derive, count: () => derivations };
	};

	it("reads the held value while the source holds the same entries", () => {
		const { derive, count } = counting();
		const source = { a: 1 };
		expect(derive(source)).toBe(derive(source));
		expect(count()).toBe(1);
	});

	it("derives again where an entry is added, replaced or removed", () => {
		const { derive, count } = counting();
		const source: Record<string, unknown> = { a: 1 };
		derive(source);
		source.b = 2;
		expect(derive(source).keys, "an added entry").toEqual(["a", "b"]);
		source.b = 3;
		derive(source);
		delete source.a;
		expect(derive(source).keys, "a removed entry").toEqual(["b"]);
		expect(count(), "one derivation for each change").toBe(4);
	});

	it("holds a value for each source apart", () => {
		const { derive, count } = counting();
		const one = { a: 1 };
		const other = { a: 1 };
		derive(one);
		derive(other);
		derive(one);
		expect(count()).toBe(2);
	});
});

describe("a derivation held per steppers' steps", () => {
	class Held extends AStepper {
		description = "Holds steps that a test adds, replaces and removes.";
		steps: TStepperSteps = declareSteps({ one: { description: TEST_STEP, exact: "one", action: async () => Promise.resolve(OK) } });
	}
	const counting = () => {
		let derivations = 0;
		const derive = heldPerSteps((steppers: readonly AStepper[]) => ({ derivation: ++derivations, keys: steppers.flatMap((stepper) => Object.keys(stepper.steps)) }));
		return { derive, count: () => derivations };
	};

	it("reads the held value while each stepper holds the same steps, and derives again where a step or a stepper is added, replaced or removed", () => {
		const { derive, count } = counting();
		const stepper = new Held();
		const steppers: AStepper[] = [stepper];
		expect(derive(steppers)).toBe(derive(steppers));
		const step = { description: TEST_STEP, exact: "two", action: async () => Promise.resolve(OK) };
		stepper.steps.two = step;
		expect(derive(steppers).keys, "an added step").toEqual(["one", "two"]);
		stepper.steps.two = { ...step };
		derive(steppers);
		delete stepper.steps.two;
		expect(derive(steppers).keys, "a removed step").toEqual(["one"]);
		steppers.push(new Held());
		expect(derive(steppers).keys, "an added stepper").toEqual(["one", "one"]);
		expect(count(), "one derivation for each change").toBe(5);
	});
});
