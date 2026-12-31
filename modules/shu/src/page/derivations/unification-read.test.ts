/** The types whose changes make the page read again what it holds and what holds over it. */
import { describe, expect, it } from "vitest";
import { HOLDING } from "@haibun/core/lib/domains/holding.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { BODY_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { INVALIDATION_LABEL, STANDING_QUERY_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { holdingReads, unificationReads } from "./unification-read.js";

const PERSISTED: Parameters<typeof unificationReads>[1] = { Badge: { edges: {}, holding: HOLDING.credential }, Scenery: { edges: {} } };

describe("the types whose changes change what the page holds", () => {
	it("are those that declare what their reader holds, the steps, and what states a record unsettled", () => {
		expect([...holdingReads(PERSISTED)].sort()).toEqual(["Badge", BODY_LABEL, EARL_LABEL.assertion, INVALIDATION_LABEL, SEQ_PATH_LABEL, STANDING_QUERY_LABEL].sort());
	});

	it("change the unification too, whose goals hold over what the page holds", () => {
		const reads = unificationReads([], PERSISTED);
		expect([...holdingReads(PERSISTED)].filter((type) => !reads.has(type))).toEqual([]);
		expect(reads.has("Scenery")).toBe(false);
	});
});
