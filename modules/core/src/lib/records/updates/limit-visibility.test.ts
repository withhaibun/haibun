import { describe, expect, it } from "vitest";
import { Access } from "../../domains/access-levels.js";
import { REFUSAL_CAUSE } from "../../domains/refusal-terms.js";
import { INVALIDATION_DOMAINS, INVALIDATION_LABEL, STANDING_QUERY_LABEL } from "../domains/invalidation.js";
import { shapesBeforeLevelNames } from "../../test/update-rules.js";
import { updates } from "./limit-visibility.js";

describe("the update of the queued records whose refusal now states a limit as a visibility", () => {
	const sendsAbove = (ceiling: string) => ({
		cause: REFUSAL_CAUSE.sendsAbove,
		to: "a group",
		receives: { ceiling },
		turn: { ceiling: Access.confidential, audience: "urn:group:a" },
	});

	it("leads from the shapes a store held before, which aren't those the types declare", () => {
		const from = shapesBeforeLevelNames(updates.map((update) => update.from));
		expect(from).toEqual({ [INVALIDATION_LABEL]: "sWFS6y2W1IN_XsLRrYCbqlmvHYWC4Y6NK6J0KZ78GKg", [STANDING_QUERY_LABEL]: "IOqIxywoxwtgYM8Uk55g9NwH0HeOWsj1bazRi6ciByM" });
		expect(from).not.toEqual(shapesBeforeLevelNames(INVALIDATION_DOMAINS));
	});

	it("reads a refusal whose limit states opened, and gives the limit the visibility of that level, which the type declares now", () => {
		for (const { from, next } of updates) {
			const queued = { accessLevel: Access.confidential, "@type": INVALIDATION_LABEL, refused: sendsAbove(Access.disclosed) };
			expect(from.schema.safeParse(queued).error?.issues.filter(({ path }) => path[0] === "refused")).toEqual([]);
			expect(
				next(
					queued,
					[],
					() => false,
					() => undefined,
				).refused,
			).toEqual(sendsAbove(Access.unrestricted));
			const other = { ...queued, refused: { cause: REFUSAL_CAUSE.unproven } };
			expect(
				next(
					other,
					[],
					() => false,
					() => undefined,
				),
				"a record of another refusal is kept as it is",
			).toBe(other);
		}
	});
});
