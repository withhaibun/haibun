import { describe, expect, it } from "vitest";
import { Access } from "../../domains/resources.js";
import type { AccessLevel } from "../../domains/access-levels.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import { AN_UNREAD_RECORD, levelBoundBreach, levelBreachRefused, WIDER_THAN_EDGE_TARGET, type TBoundReads } from "./level-bounds.js";
import type { TPart } from "./unit-parts.js";

const TARGET = { label: "Email", id: "e1" };
const tagging = (boundsLevel: boolean, accessLevel: AccessLevel = Access.private): TPart => ({
	label: "Tagging",
	id: "t1",
	fields: { accessLevel },
	edges: [{ rel: "hasTarget", ...TARGET, target: EDGE_TARGET.held, replaces: true, ...(boundsLevel ? { boundsLevel: true } : {}) }],
});
/** A store whose writer reads the target at `level`, and which holds nothing of the tag. */
const targetAt = (level: AccessLevel | undefined): Omit<TBoundReads, "bound"> => ({
	levelOf: () => level,
	heldLevelOf: () => undefined,
	heldBounds: () => {
		throw new Error("a new record's held edges aren't read");
	},
	copies: false,
});

describe("the bound a record's level takes from its bounding edge's target", () => {
	it("writes a record read as narrowly as its target or more narrowly, and refuses one read more widely", () => {
		expect(levelBoundBreach([tagging(true)], targetAt(Access.public))).toBeUndefined();
		expect(levelBoundBreach([tagging(true, Access.opened)], targetAt(Access.opened))).toBeUndefined();
		const breach = levelBoundBreach([tagging(true, Access.public)], targetAt(Access.private));
		expect(breach).toMatchObject({ part: { label: "Tagging", id: "t1" }, level: Access.public, target: Access.private });
		const refused = breach && levelBreachRefused(breach);
		expect(refused?.refused).toEqual({ cause: "exceeds", bound: "accessLevel", stated: Access.public, held: Access.private });
		expect(refused?.message).toContain(`${WIDER_THAN_EDGE_TARGET} ${TARGET.label}`);
	});

	it("writes a public record on an opened one, which every reader reads as it reads a public one", () => {
		expect(levelBoundBreach([tagging(true, Access.public)], targetAt(Access.opened))).toBeUndefined();
		expect(levelBoundBreach([tagging(true, Access.opened)], targetAt(Access.public))).toBeUndefined();
	});

	it("refuses a record whose reference's level can't be read, leaves an unheld target to the write's check of its targets, and leaves an edge that doesn't bound its record", () => {
		const referenced: TPart = { ...tagging(true), edges: tagging(true).edges.map((edge) => ({ ...edge, target: EDGE_TARGET.reference })) };
		expect(levelBoundBreach([referenced], targetAt(undefined))).toMatchObject({ target: undefined });
		expect(levelBoundBreach([tagging(true)], targetAt(undefined))).toBeUndefined();
		expect(levelBoundBreach([tagging(false, Access.public)], targetAt(Access.private))).toBeUndefined();
	});

	it("doesn't bound a copy again, whose own store bounded it by records this one may not hold", () => {
		const copied = { ...tagging(true, Access.public), edges: tagging(true).edges.map((edge) => ({ ...edge, target: EDGE_TARGET.reference })) };
		for (const level of [undefined, Access.private]) expect(levelBoundBreach([copied], { ...targetAt(level), copies: true })).toBeUndefined();
	});

	it("compares a record a write opens with the targets of the edges its store holds, apart from those the write replaces or opens as well", () => {
		const opening = (part: Partial<TPart>): TPart => ({ ...tagging(true, Access.public), edges: [], ...part });
		const holding = (read: boolean): Omit<TBoundReads, "bound"> => ({
			...targetAt(Access.public),
			heldLevelOf: ({ label }) => (label === TARGET.label ? undefined : Access.private),
			heldBounds: () => [{ ...TARGET, rel: "hasTarget", level: Access.private, read }],
		});
		const messageOf = (read: boolean) => {
			const breach = levelBoundBreach([opening({})], holding(read));
			return breach === undefined ? undefined : levelBreachRefused(breach).message;
		};
		expect(messageOf(true)).toContain(TARGET.id);
		expect(messageOf(false)).toContain(AN_UNREAD_RECORD);
		expect(messageOf(false), "the target its writer doesn't read").not.toContain(TARGET.id);
		expect(levelBoundBreach([opening({ removes: ["hasTarget"] })], holding(true))).toBeUndefined();
		expect(levelBoundBreach([opening({ edges: tagging(true).edges })], holding(true)), "another target, read as widely").toBeUndefined();
		expect(levelBoundBreach([opening({}), { ...TARGET, fields: { accessLevel: Access.public }, edges: [] }], holding(true)), "its target opened in one write").toBeUndefined();
	});
});
