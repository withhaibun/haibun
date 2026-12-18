import { describe, expect, it } from "vitest";
import { failWithDefaults, passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { MODIFIER } from "@haibun/core/lib/domains/modifiers.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal-terms.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import { LogicStepper } from "@haibun/core/lib/test/logic-stepper.js";

const STEPPERS = [Haibun, ResourcesStepper, LogicStepper];
const RECORD = { persistedAs: "Tagging", id: "abc" };
const REASON = "the passage isn't a craft";
/** A line's text as a quoted argument of another line states it. */
const quoted = (text: string) => JSON.stringify(text);
const RECALL = `recall ${quoted(JSON.stringify(RECORD))} because ${quoted(REASON)}`;

describe("a step that ends with a modifier", () => {
	it("renders its line from its term as written", async () => {
		const ran = await passWithDefaults(`line ${quoted(RECALL)} renders from its term as written`, STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
	});

	it("refuses a value its modifier's domain doesn't admit, before the step acts", async () => {
		const ran = await failWithDefaults(`recall ${quoted(JSON.stringify(RECORD))} because "  "`, STEPPERS);
		expect(ran.featureResults[0]?.stepResults.at(-1)).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.invalid, field: MODIFIER.because.slot } });
	});
});
