/**
 * The waypoint terms reuse PROV where it states the relation, and name the rest under haibun's prefix.
 */
import { describe, expect, it } from "vitest";
import { PROV_USED, WAYPOINT_TERMS } from "./vocabularies.js";
import { HAIBUN_PREFIX } from "./resource-identity.js";

describe("the terms of a feature's waypoints", () => {
	it("state that a feature uses a waypoint as PROV's used, and name each other term under haibun's prefix", () => {
		const { uses, ...haibun } = WAYPOINT_TERMS;
		expect(uses).toBe(PROV_USED);
		for (const term of Object.values(haibun)) expect(term.startsWith(`${HAIBUN_PREFIX}:`), term).toBe(true);
	});
});
