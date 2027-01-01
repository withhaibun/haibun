import { describe, expect, it } from "vitest";
import { REFUSAL_CAUSE } from "../../domains/refusal-terms.js";
import { INVALIDATION_LABEL, STANDING_QUERY_LABEL } from "../domains/invalidation.js";
import { shapeDigest, storedTypeSchemas, wireJsonSchemas } from "../domains/stored-shapes.js";
import { updates } from "./refused-step.js";

describe("the update of the queued records whose refusal for lack of an action can name the step that requires it", () => {
	it("leads from the shapes a store held before, whatever the types declare later", () => {
		const shapes = Object.entries(wireJsonSchemas(storedTypeSchemas(updates.map(({ from }) => from))));
		expect(Object.fromEntries(shapes.map(([label, schema]) => [label, shapeDigest(schema)]))).toEqual({
			[INVALIDATION_LABEL]: "P3iN9he7EG8_ElEF9oKIi81gxPT0bZa8r6pQpffAnkA",
			[STANDING_QUERY_LABEL]: "6iFueeMenP_x0yE6U9Pxcs-DHzBHc9o5rwSTHiJUDOc",
		});
	});

	it("reads an earlier refusal, and none that names a step", () => {
		const refused = { cause: REFUSAL_CAUSE.lacksAction, action: "Widget:write" };
		for (const { from } of updates) {
			const issuesOf = (cause: unknown) => from.schema.safeParse({ refused: cause }).error?.issues.filter(({ path }) => path[0] === "refused");
			expect(issuesOf(refused)).toEqual([]);
			expect(issuesOf({ ...refused, step: "Widgets-write" })).not.toEqual([]);
		}
	});
});
