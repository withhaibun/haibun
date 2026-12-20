import { describe, expect, it } from "vitest";
import { declareTargets } from "./declared-at.js";
import { ConcernTargetSchema } from "./domain-definition.js";
import { SHU_VOCABULARY } from "./vocabularies.js";

describe("a page target that is a fault", () => {
	it("states the fault in its declaration, and a target that isn't a fault doesn't state one", () => {
		const { declarations } = declareTargets(SHU_VOCABULARY, {
			"refusal-cause": { keyed: false, fault: true, description: "The cause a refusal states" },
			"chat-submit": { keyed: false, description: "The control that sends the question a reader wrote" },
		});
		expect(declarations.map(({ concern, fault }) => [concern, fault])).toEqual([
			["shu:refusal-cause", true],
			["shu:chat-submit", undefined],
		]);
	});

	it("takes a fault stated as true and refuses a fault stated as another value", () => {
		expect(ConcernTargetSchema.safeParse({ concern: "shu:refusal-cause", keyed: false, fault: true, description: "The cause" }).success).toBe(true);
		expect(ConcernTargetSchema.safeParse({ concern: "shu:refusal-cause", keyed: false, fault: false, description: "The cause" }).success).toBe(false);
		expect(ConcernTargetSchema.safeParse({ concern: "shu:refusal-cause", keyed: false, fault: "yes", description: "The cause" }).success).toBe(false);
	});
});
