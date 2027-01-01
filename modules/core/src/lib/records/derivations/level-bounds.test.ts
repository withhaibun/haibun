import { describe, expect, it } from "vitest";
import { Access } from "../../domains/resources.js";
import type { AccessLevel } from "../../domains/access-levels.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import { AN_UNREAD_RECORD, levelBoundBreach, levelBreachRefused, WIDER_THAN_EDGE_TARGET, type TBoundReads } from "./level-bounds.js";
import type { TPart } from "./unit-parts.js";

const TARGET = { label: "Email", id: "e1" };
const tagging = (boundsLevel: boolean, accessLevel: AccessLevel = Access.confidential): TPart => ({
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
		expect(levelBoundBreach([tagging(true)], targetAt(Access.unrestricted))).toBeUndefined();
		expect(levelBoundBreach([tagging(true, Access.disclosed)], targetAt(Access.disclosed))).toBeUndefined();
		const breach = levelBoundBreach([tagging(true, Access.unrestricted)], targetAt(Access.confidential));
		expect(breach).toMatchObject({ part: { label: "Tagging", id: "t1" }, level: Access.unrestricted, target: Access.confidential });
		const refused = breach && levelBreachRefused(breach);
		expect(refused?.refused).toEqual({ cause: "exceeds", bound: "accessLevel", stated: Access.unrestricted, held: Access.confidential });
		expect(refused?.message).toContain(`${WIDER_THAN_EDGE_TARGET} ${TARGET.label}`);
	});

	it("writes an unrestricted record on a disclosed one, which every reader reads as it reads an unrestricted one", () => {
		expect(levelBoundBreach([tagging(true, Access.unrestricted)], targetAt(Access.disclosed))).toBeUndefined();
		expect(levelBoundBreach([tagging(true, Access.disclosed)], targetAt(Access.unrestricted))).toBeUndefined();
	});

	it("refuses a record whose reference's level can't be read, leaves an unheld target to the write's check of its targets, and leaves an edge that doesn't bound its record", () => {
		const referenced: TPart = { ...tagging(true), edges: tagging(true).edges.map((edge) => ({ ...edge, target: EDGE_TARGET.reference })) };
		expect(levelBoundBreach([referenced], targetAt(undefined))).toMatchObject({ target: undefined });
		expect(levelBoundBreach([tagging(true)], targetAt(undefined))).toBeUndefined();
		expect(levelBoundBreach([tagging(false, Access.unrestricted)], targetAt(Access.confidential))).toBeUndefined();
	});

	it("doesn't bound a copy again, whose own store bounded it by records this one may not hold", () => {
		const copied = { ...tagging(true, Access.unrestricted), edges: tagging(true).edges.map((edge) => ({ ...edge, target: EDGE_TARGET.reference })) };
		for (const level of [undefined, Access.confidential]) expect(levelBoundBreach([copied], { ...targetAt(level), copies: true })).toBeUndefined();
	});

	it("compares a record a write opens with the targets of the edges its store holds, apart from those the write replaces or opens as well", () => {
		const opening = (part: Partial<TPart>): TPart => ({ ...tagging(true, Access.unrestricted), edges: [], ...part });
		const holding = (read: boolean): Omit<TBoundReads, "bound"> => ({
			...targetAt(Access.unrestricted),
			heldLevelOf: ({ label }) => (label === TARGET.label ? undefined : Access.confidential),
			heldBounds: () => [{ ...TARGET, rel: "hasTarget", level: Access.confidential, read }],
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
		expect(
			levelBoundBreach([opening({}), { ...TARGET, fields: { accessLevel: Access.unrestricted }, edges: [] }], holding(true)),
			"its target opened in one write",
		).toBeUndefined();
	});
});
