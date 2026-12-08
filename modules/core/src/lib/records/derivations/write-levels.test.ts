import { describe, expect, it } from "vitest";
import { readAction, writeAction, type TAccessBound } from "../../domains/actions.js";
import { REFUSAL_CAUSE, REMEDY } from "../../domains/refusal-terms.js";
import { Access, BODY_LABEL, LinkRelations, type AccessLevel } from "../../domains/resources.js";
import { leveledParts, leveledUnit, SERVED_LEVELS, statedLevel, type TLeveledPart, type TLevelRule } from "./write-levels.js";
import { statesOnlyId, type TPart } from "./unit-parts.js";

const LEVEL = LinkRelations.ACCESS_LEVEL.rel;
const [NOTE, PUBLISHED] = ["Note", "Published"];
const DECLARED: Record<string, readonly AccessLevel[]> = {
	[NOTE]: [Access.private, Access.opened, Access.public],
	[PUBLISHED]: [Access.public],
	[BODY_LABEL]: [Access.private, Access.opened, Access.public],
};
const ruleOf = (bound: TAccessBound): TLevelRule => ({ declared: (type) => (DECLARED[type] === undefined ? undefined : { type, levels: DECLARED[type] }), bound });
const UNBOUNDED = ruleOf({ ceiling: undefined, held: undefined });
const PRIVATE_READER = ruleOf({ ceiling: Access.private, held: [readAction(Access.private)] });
const PUBLIC_READER = ruleOf({ ceiling: Access.public, held: [readAction(Access.public)] });
const partOf = (label: string, id: string, fields: Record<string, unknown>): TPart => ({ label, id, fields, edges: [] });
const levelsOf = (rule: TLevelRule, parts: readonly TPart[], unstated: AccessLevel | undefined = undefined) =>
	leveledParts(
		parts.map((part) => ({ part })),
		rule,
		() => unstated,
	).map(({ part }) => part.fields[LEVEL]);

describe("the level a store writes each part at", () => {
	it("writes a part at the level it states, else the level the store holds or the call writes, else its type's level within the writer's bound", () => {
		expect(levelsOf(UNBOUNDED, [partOf(NOTE, "n1", { [LEVEL]: Access.opened })]), "a stated level").toEqual([Access.opened]);
		expect(levelsOf(UNBOUNDED, [partOf(NOTE, "n1", {})], Access.private), "a held level, where the part doesn't state one").toEqual([Access.private]);
		expect(levelsOf(UNBOUNDED, [partOf(NOTE, "n1", {})]), "a type's broadest level, for actuality's own write").toEqual([Access.private]);
		expect(levelsOf(PUBLIC_READER, [partOf(NOTE, "n1", {})]), "a type's level within a public reader's ceiling").toEqual([Access.public]);
	});

	it("writes a Body at the level of the record that owns it, where the Body doesn't state its own", () => {
		const body: TPart = { ...partOf(BODY_LABEL, "b1", { text: "says" }), contentOf: { label: NOTE, id: "n1", changed: ["says"] } };
		expect(levelsOf(UNBOUNDED, [body, partOf(NOTE, "n1", { [LEVEL]: Access.opened })])).toEqual([Access.opened, Access.opened]);
	});

	it("refuses a part above the writer's capability, a level its type doesn't declare, and a part without a level of a type that doesn't declare one", () => {
		expect(() => levelsOf(PRIVATE_READER, [partOf(NOTE, "n1", { [LEVEL]: Access.public })]), "a stated level above the ceiling").toThrow(writeAction(Access.public));
		expect(() => levelsOf(PRIVATE_READER, [partOf(NOTE, "n1", {})], Access.public), "a held level above the ceiling").toThrow(writeAction(Access.public));
		expect(() => levelsOf(PRIVATE_READER, [partOf(PUBLISHED, "p1", {})]), "a type's one level above the ceiling").toThrow(writeAction(Access.public));
		expect(() => levelsOf(UNBOUNDED, [partOf(PUBLISHED, "p1", { [LEVEL]: Access.private })]), "an undeclared level").toThrow(/declares its records at public/);
		expect(() => levelsOf(SERVED_LEVELS, [partOf("Undeclared", "u1", {})])).toThrow(
			expect.objectContaining({ refused: expect.objectContaining({ cause: REFUSAL_CAUSE.invalid, field: LEVEL }), remedy: { do: REMEDY.edit, field: LEVEL } }),
		);
	});

	it("holds what a site served at the level each record states, or the level the store holds it at", () => {
		expect(levelsOf(SERVED_LEVELS, [partOf("Undeclared", "u1", { [LEVEL]: Access.public })])).toEqual([Access.public]);
		expect(levelsOf(SERVED_LEVELS, [partOf("Undeclared", "u1", {})], Access.opened)).toEqual([Access.opened]);
	});

	it("reads a reference that states its level alone as a reference, and a null as a part that doesn't state a level", () => {
		const [reference] = leveledUnit({ verb: "merge", version: undefined, record: { label: NOTE, id: "n1" }, parts: [partOf(NOTE, "n1", {})] }, UNBOUNDED, () => undefined).parts;
		expect(reference && statesOnlyId(reference)).toBe(true);
		expect(statedLevel(null)).toBeUndefined();
	});

	it("requires a level of each part a store writes", () => {
		// @ts-expect-error a part a store writes states its level
		const unleveled: TLeveledPart = partOf(NOTE, "n1", {});
		expect(unleveled.fields).toEqual({});
	});
});
