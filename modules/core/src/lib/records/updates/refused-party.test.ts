import { describe, expect, it } from "vitest";
import { REFUSAL_CAUSE } from "../../domains/refusal-terms.js";
import { INVALIDATION_LABEL, STANDING_QUERY_LABEL } from "../domains/invalidation.js";
import { shapesBeforeLevelNames } from "../../test/update-rules.js";
import { updates } from "./refused-party.js";

describe("the update of the queued records whose refusal now states a delegation", () => {
	it("leads from the shapes a store held before, whatever the types declare later", () => {
		expect(shapesBeforeLevelNames(updates.map(({ from }) => from))).toEqual({
			[INVALIDATION_LABEL]: "UQxrMPW2bI-5smr6U6LphtESrd4rUN4QfZHF-Ukmi7I",
			[STANDING_QUERY_LABEL]: "dEjnzzYZX3Ir7FbZ-VGu68VdYuhT2Cd3kmxaYw29CKA",
		});
	});

	it("reads an earlier refusal, and none that states a delegation", () => {
		const refused = { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: "Widget", id: "w" } };
		for (const { from } of updates) {
			const issuesOf = (cause: unknown) => from.schema.safeParse({ refused: cause }).error?.issues.filter(({ path }) => path[0] === "refused");
			expect(issuesOf(refused)).toEqual([]);
			expect(issuesOf({ ...refused, acting: { action: "Widget:write" } })).not.toEqual([]);
		}
	});
});
