import { describe, expect, it } from "vitest";
import { Access } from "../../domains/resources.js";
import type { AccessLevel } from "../../domains/access-levels.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import { levelBoundBreach, levelBreachRefused, WIDER_THAN_EDGE_TARGET } from "./level-bounds.js";
import type { TPart } from "./unit-parts.js";

const TARGET = { label: "Email", id: "e1" };
const tagging = (boundsLevel: boolean): TPart => ({
	label: "Tagging",
	id: "t1",
	fields: { accessLevel: Access.private },
	edges: [{ rel: "hasTarget", ...TARGET, target: EDGE_TARGET.held, replaces: true, ...(boundsLevel ? { boundsLevel: true } : {}) }],
});
const levels = (tag: AccessLevel, target: AccessLevel | undefined) => (name: { label: string }) => Promise.resolve(name.label === "Tagging" ? tag : target);

describe("the bound a record's level takes from its bounding edge's target", () => {
	it("writes a record read as narrowly as its target or more narrowly, and refuses one read more widely", async () => {
		expect(await levelBoundBreach([tagging(true)], levels(Access.private, Access.public))).toBeUndefined();
		expect(await levelBoundBreach([tagging(true)], levels(Access.opened, Access.opened))).toBeUndefined();
		const breach = await levelBoundBreach([tagging(true)], levels(Access.public, Access.private));
		expect(breach).toMatchObject({ part: { label: "Tagging", id: "t1" }, level: Access.public, target: Access.private });
		const refused = breach && levelBreachRefused(breach);
		expect(refused?.refused).toEqual({ cause: "exceeds", bound: "accessLevel", stated: Access.public, held: Access.private });
		expect(refused?.message).toContain(`${WIDER_THAN_EDGE_TARGET} ${TARGET.label}`);
	});

	it("refuses a record whose reference's level can't be read, leaves an unheld target to the write's check of its targets, and leaves an edge that doesn't bound its record", async () => {
		const referenced: TPart = { ...tagging(true), edges: tagging(true).edges.map((edge) => ({ ...edge, target: EDGE_TARGET.reference })) };
		expect(await levelBoundBreach([referenced], levels(Access.private, undefined))).toMatchObject({ target: undefined });
		expect(await levelBoundBreach([tagging(true)], levels(Access.private, undefined))).toBeUndefined();
		expect(await levelBoundBreach([tagging(false)], levels(Access.public, Access.private))).toBeUndefined();
	});
});
