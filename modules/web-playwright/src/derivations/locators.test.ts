import { beforeAll, describe, it, expect } from "vitest";
import { AStepper, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { domainParts } from "@haibun/core/lib/domains/domains.js";
import { OK, type TStepValue } from "@haibun/core/lib/domains/protocol.js";
import { failWithDefaults, passWithDefaults, warmSteppers } from "@haibun/core/lib/test/lib.js";
import { LogicStepper } from "@haibun/core/lib/test/logic-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { invalidFieldLead } from "@haibun/core/lib/domains/refusal.js";

/** The issue code zod states for a value of the wrong type, which a refusal of a field names. */
const ZOD_INVALID_TYPE = "invalid_type";
import { locatorOf, noLocatorDomainRefusal, pickLocator, wayLocator } from "./locators.js";
import { CONCERN_METHOD, DOMAIN_PAGE_CONCERN, DOMAIN_PAGE_LOCATOR, DOMAIN_PAGE_TARGET, DOMAIN_PAGE_TEXT, WebPlaywrightDomains } from "../domains/web-playwright.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";

const aimed: unknown[] = [];

class Targets extends AStepper implements IHasCycles {
	description = "A step that aims at a page target and records the value it receives.";
	cycles: IStepperCycles = { getConcerns: () => ({ domains: WebPlaywrightDomains }) };
	steps = declareSteps({
		aim: {
			description: TEST_STEP,
			gwta: `aim at {target: ${DOMAIN_PAGE_TARGET}}`,
			action: async ({ target }) => {
				await Promise.resolve();
				aimed.push(target);
				return OK;
			},
		},
	});
}

beforeAll(() => warmSteppers([Targets, VariablesStepper, LogicStepper]));

describe("how a place on a page is found", () => {
	it("selects page text for a literal's union domain, and the specific locator domain a union contains otherwise", () => {
		expect(pickLocator(domainParts(DOMAIN_PAGE_TARGET)).domain).toBe(DOMAIN_PAGE_TEXT);
		expect(pickLocator([DOMAIN_PAGE_CONCERN, DOMAIN_PAGE_LOCATOR]).domain).toBe(DOMAIN_PAGE_CONCERN);
		expect(pickLocator([DOMAIN_PAGE_LOCATOR]).domain).toBe(DOMAIN_PAGE_LOCATOR);
		expect(() => pickLocator(["number"])).toThrow(noLocatorDomainRefusal(["number"]));
	});

	it("names a Playwright method, prefix and suffix for each way a click finds: a snapshot's reference and a concern take them", () => {
		expect(wayLocator("reference")).toMatchObject({ method: "locator", prefix: "aria-ref=", suffix: "" });
		expect(wayLocator("concern")).toMatchObject({ domain: DOMAIN_PAGE_CONCERN, method: CONCERN_METHOD });
	});

	it("locates a literal that is a concern's CURIE by its concern, and any other literal as page text", () => {
		expect(locatorOf({ term: "shu:actions-bar", domain: DOMAIN_PAGE_TARGET, value: "shu:actions-bar", origin: "quoted" }).domain).toBe(DOMAIN_PAGE_CONCERN);
		expect(locatorOf({ term: "Saved: 3", domain: DOMAIN_PAGE_TARGET, value: "Saved: 3", origin: "quoted" }).domain).toBe(DOMAIN_PAGE_TEXT);
	});

	it("passes a page target as a TStepValue with its locator domain, and refuses a value of another domain", async () => {
		aimed.length = 0;
		const found = await passWithDefaults(
			[{ path: "/features/f.feature", content: 'set save as page-concern to "t:save-button"\nset s as string to "Saved"\naim at save\naim at "Save"\naim at s' }],
			[Targets, VariablesStepper, LogicStepper],
		);
		expect(found.ok).toBe(true);
		expect(aimed.map((target) => ({ value: (target as TStepValue).value, locatorDomain: locatorOf(target as TStepValue).domain }))).toEqual([
			{ value: "t:save-button", locatorDomain: DOMAIN_PAGE_CONCERN },
			{ value: "Save", locatorDomain: DOMAIN_PAGE_TEXT },
			{ value: "Saved", locatorDomain: DOMAIN_PAGE_TEXT },
		]);
		const refused = await failWithDefaults([{ path: "/features/f.feature", content: "set count as number to 3\naim at count" }], [Targets, VariablesStepper, LogicStepper]);
		expect(refused.failure?.error.message).toMatch(`${invalidFieldLead("target")}${ZOD_INVALID_TYPE}`);
	});
});
