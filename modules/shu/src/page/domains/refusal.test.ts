/**
 * Tests of the read-again remedy's schema: it names the read the reader re-calls, the failed site call as a reference or the page's own
 * read in words, and a read-again remedy built without a read fails the schema where it is built.
 */
import { describe, expect, it } from "vitest";
import { noteReadAgain, PageRemedySchema, READ_AGAIN_DO, ReadAgainSchema, readAgain, readAgainOf, readPageAgain } from "./refusal.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const METHOD = stepMethodName("GraphSourceStepper", "graphQuery");
const DEVICE_READ = "the actualities this device holds";

describe("a read again remedy", () => {
	it("names the failed call it reads again, as the step reference that links it", () => {
		const again = () => undefined;
		const remedy = readAgain({ method: METHOD, params: { label: "Email" } }, again);
		expect(ReadAgainSchema.safeParse(remedy).success).toBe(true);
		expect(remedy).toEqual({ do: READ_AGAIN_DO, reads: { ref: { kind: "step", target: { method: METHOD, params: { label: "Email" } } } } });
		expect(readAgainOf(remedy)).toBe(again);
	});

	it("names the page's own read in words where no call links it", () => {
		const again = () => undefined;
		const remedy = readPageAgain(DEVICE_READ, again);
		expect(remedy).toEqual({ do: READ_AGAIN_DO, reads: { said: DEVICE_READ } });
		expect(readAgainOf(remedy)).toBe(again);
	});

	it("is performed by the function noted for its refusal, which a refusal rebuilt with the remedy keeps", () => {
		const again = () => undefined;
		const refusal = { error: "failed", remedy: readAgain({ method: METHOD, params: {} }) };
		expect(readAgainOf(refusal.remedy)).toBeUndefined();
		noteReadAgain(refusal, again);
		expect(readAgainOf({ ...refusal, error: "the list: failed" }.remedy)).toBe(again);
	});

	it("is refused where it carries no read, so a read again can't be built naming nothing", () => {
		expect(ReadAgainSchema.safeParse({ do: READ_AGAIN_DO }).success).toBe(false);
		expect(PageRemedySchema.safeParse({ do: READ_AGAIN_DO }).success).toBe(false);
		expect(ReadAgainSchema.safeParse({ do: READ_AGAIN_DO, reads: { said: "" } }).success).toBe(false);
	});

	it("refuses a method that names no step", () => {
		expect(ReadAgainSchema.safeParse({ do: READ_AGAIN_DO, reads: { ref: { kind: "step", target: { method: "no dots here", params: {} } } } }).success).toBe(false);
	});
});
