import { describe, expect, it } from "vitest";
import { failWithDefaults, passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { MODIFIER } from "@haibun/core/lib/domains/modifiers.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal-terms.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { LogicStepper } from "@haibun/core/lib/test/logic-stepper.js";
import WebServerStepper from "./web-server-stepper.js";

const STEPPERS = [Haibun, WebServerStepper, LogicStepper];
const REASON = "its config changed";
const STOP = `stop this instance because ${JSON.stringify(REASON)}`;

describe("the step that stops this instance, which ends with the because modifier", () => {
	it("renders its line from its term as written", async () => {
		const ran = await passWithDefaults(`line ${JSON.stringify(STOP)} renders from its term as written`, STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
	});

	it("reads a call that names the modifier's value by its slot as the same term as its line", async () => {
		const input = JSON.stringify({ [MODIFIER.because.slot]: REASON });
		const ran = await passWithDefaults(`call "WebServerStepper-stopInstance" with ${input} is the line ${JSON.stringify(STOP)}`, STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
	});

	it("refuses a reason that is empty, before the step acts", async () => {
		const ran = await failWithDefaults('stop this instance because "  "', STEPPERS);
		expect(ran.featureResults[0]?.stepResults.at(-1)).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.invalid, field: MODIFIER.because.slot } });
	});
});
