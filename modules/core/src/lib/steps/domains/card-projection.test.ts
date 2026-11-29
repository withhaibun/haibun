/**
 * A card names the records its edges reach, and the page links the origin of a record whose id is a web address, so a card's origin
 * is the origin of a web address.
 */
import { describe, expect, it } from "vitest";
import { CardRefTargetSchema } from "./card-projection.js";

const REACHED = { id: "https://site.test/actors/me", persistedAs: "Person", displayLabel: "me" };

describe("a record a card names", () => {
	it("states the origin of its web address", () => {
		expect(CardRefTargetSchema.safeParse({ ...REACHED, origin: "https://site.test" }).success).toBe(true);
		expect(CardRefTargetSchema.safeParse(REACHED).success, "a record whose id isn't a web address leaves its origin out").toBe(true);
	});

	it.each(["javascript:alert(1)", "https://site.test/actors/me", "data:text/html,hi"])("refuses %s as an origin, which the page would link", (origin) => {
		expect(CardRefTargetSchema.safeParse({ ...REACHED, origin }).success).toBe(false);
	});
});
