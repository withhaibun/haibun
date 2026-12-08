import { describe, expect, it } from "vitest";
import { getDefaultWorld } from "../test/lib.js";
import { getCoreDomains } from "./core-domains.js";
import { HELD_BY } from "../domains/resources.js";

describe("the core's declared types", () => {
	it("group with configuration each type whose records the declarations hold, so the index doesn't open on one", () => {
		const held = Object.values(getCoreDomains(getDefaultWorld())).flatMap(({ topology }) =>
			topology && "heldBy" in topology && topology.heldBy === HELD_BY.declarations ? [topology] : [],
		);
		expect(held.length).toBeGreaterThan(0);
		expect(held.filter((topology) => !("configuration" in topology && topology.configuration === true)).map(({ persistedAs }) => persistedAs)).toEqual([]);
	});
});
