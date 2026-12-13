/**
 * Tests of the read-again remedy's schema: it names the read the reader re-calls, the failed site call as a reference or the page's own
 * read in words, and a read-again remedy built without a read fails the schema where it is built.
 */
import { describe, expect, it } from "vitest";
import { failedReadSaid, PageRemedySchema, READ_AGAIN_DO, ReadAgainSchema, readAgain, readPageAgain } from "./refusal.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const METHOD = stepMethodName("GraphSourceStepper", "graphQuery");
const DEVICE_READ = "the actualities this device holds";

describe("a read again remedy", () => {
	it("names the failed call it reads again, as the step reference that links it", () => {
		const remedy = readAgain({ method: METHOD, params: { label: "Email" } });
		expect(ReadAgainSchema.safeParse(remedy).success).toBe(true);
		expect(remedy).toEqual({ do: READ_AGAIN_DO, reads: { ref: { kind: "step", target: { method: METHOD, params: { label: "Email" } } } } });
		expect(failedReadSaid(ReadAgainSchema.parse(remedy))).toBe(METHOD);
	});

	it("names the page's own read in words where no call links it", () => {
		expect(ReadAgainSchema.safeParse(readPageAgain(DEVICE_READ)).success).toBe(true);
		expect(failedReadSaid(ReadAgainSchema.parse(readPageAgain(DEVICE_READ)))).toBe(DEVICE_READ);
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
