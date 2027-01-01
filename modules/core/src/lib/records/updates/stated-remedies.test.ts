import { describe, expect, it } from "vitest";
import { instructed, REMEDY } from "../../domains/refusal-terms.js";
import { INVALIDATION_LABEL, STANDING_QUERY_LABEL } from "../domains/invalidation.js";
import { shapeDigest, storedTypeSchemas, wireJsonSchemas } from "../domains/stored-shapes.js";
import { updates } from "./stated-remedies.js";

describe("the update of the queued records whose remedy can call a step again or state an instruction", () => {
	it("leads from the shapes a store held before, whatever the types declare later", () => {
		const shapes = Object.entries(wireJsonSchemas(storedTypeSchemas(updates.map(({ from }) => from))));
		expect(Object.fromEntries(shapes.map(([label, schema]) => [label, shapeDigest(schema)]))).toEqual({
			[INVALIDATION_LABEL]: "K5U-kuN9s_smQLwlxy5UIot1NXTOeMnTuTt14ABVB7k",
			[STANDING_QUERY_LABEL]: "vJRtKG3MMlIxeYvk9a2D_-y5_RUzHw-qR9w26I1BQ-s",
		});
	});

	it("reads an earlier remedy, and neither of the two it adds", () => {
		for (const { from } of updates) {
			const issuesOf = (remedy: unknown) => from.schema.safeParse({ remedy }).error?.issues.filter(({ path }) => path[0] === "remedy");
			expect(issuesOf({ do: REMEDY.edit, field: "data" })).toEqual([]);
			for (const added of [instructed("open the page over https"), { do: REMEDY.again, step: "Pool-drain" }]) expect(issuesOf(added)).not.toEqual([]);
		}
	});
});
