import { describe, expect, it } from "vitest";
import { REFUSAL_CAUSE } from "../../domains/refusal-terms.js";
import { INVALIDATION_LABEL, STANDING_QUERY_LABEL } from "../domains/invalidation.js";
import { shapesBeforeLevelNames } from "../../test/update-rules.js";
import { updates } from "./unread-correction.js";

describe("the update of the queued records whose refusal can now leave out a correction", () => {
	it("leads from the shapes a store held before, whatever the types declare later", () => {
		expect(shapesBeforeLevelNames(updates.map(({ from }) => from))).toEqual({
			[INVALIDATION_LABEL]: "hTLxx_MBK4bAIv0dXJXfstMdpVvTy68PlIzDMMYAiDs",
			[STANDING_QUERY_LABEL]: "r-piUtqGf31qZuFe79bmOLVTJD9yWTeMuigoL7Cjyek",
		});
	});

	it("reads an earlier refusal, which names its correction, and none that leaves it out", () => {
		const claim = { persistedAs: "Widget", id: "w" };
		for (const { from } of updates) {
			const issuesOf = (cause: unknown) => from.schema.safeParse({ refused: cause }).error?.issues.filter(({ path }) => path[0] === "refused");
			expect(issuesOf({ cause: REFUSAL_CAUSE.corrected, claim, correction: claim })).toEqual([]);
			expect(issuesOf({ cause: REFUSAL_CAUSE.corrected, claim })).not.toEqual([]);
		}
	});
});
