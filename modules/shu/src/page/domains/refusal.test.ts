/**
 * Tests of the read-again remedy's schema: it names the failed call the reader re-calls, and a read-again remedy built without a call
 * fails the schema where it is built.
 */
import { describe, expect, it } from "vitest";
import { PageRemedySchema, READ_AGAIN_DO, ReadAgainSchema, readAgain } from "./refusal.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const METHOD = stepMethodName("GraphSourceStepper", "graphQuery");

describe("a read again remedy", () => {
	it("names the failed call it reads again", () => {
		expect(ReadAgainSchema.safeParse(readAgain({ method: METHOD, params: { label: "Email" } })).success).toBe(true);
	});

	it("is refused where it carries no call, so a read again can't be built naming nothing", () => {
		expect(ReadAgainSchema.safeParse({ do: READ_AGAIN_DO }).success).toBe(false);
		expect(PageRemedySchema.safeParse({ do: READ_AGAIN_DO }).success).toBe(false);
	});

	it("refuses a method that names no step", () => {
		expect(ReadAgainSchema.safeParse({ do: READ_AGAIN_DO, ref: { kind: "step", target: { method: "no dots here" } } }).success).toBe(false);
	});
});
