import { describe, expect, it } from "vitest";
import { readAction, undeclaredLevelRefusal, writeAction, type TWriteBound } from "../../domains/actions.js";
import { REFUSAL_CAUSE, REMEDY } from "../../domains/refusal-terms.js";
import { Access, BODY_LABEL, LinkRelations, type AccessLevel } from "../../domains/resources.js";
import { comparesHeld, leveledUnit, SERVED_LEVELS, unitWithoutRecordRefusal, unreadLevelRefusal, writtenRecordOf, type TLevelRule } from "./write-levels.js";
import { unitParts, type TPart, type TStatedPart } from "./unit-parts.js";
import { withBodies } from "./unit-bodies.js";
import { keptLevel, WRITE_VERB, type TMergeNode, type TNode, type TWriteVerb } from "../domains/unit.js";
import type { TEdgeDeclaration, TPartDeclaration } from "./edge-declarations.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";

const LEVEL = LinkRelations.ACCESS_LEVEL.rel;
const [NOTE, PUBLISHED, FOLDER] = ["Note", "Published", "Folder"];
const DECLARED: Record<string, readonly AccessLevel[]> = {
	[NOTE]: [Access.private, Access.opened, Access.public],
	[PUBLISHED]: [Access.public],
	[BODY_LABEL]: [Access.private, Access.opened, Access.public],
};
const ruleOf = (bound: Omit<TWriteBound, "readsRecords">, readsRecords = true): TLevelRule => ({
	declared: (type) => (DECLARED[type] === undefined ? undefined : { type, levels: DECLARED[type] }),
	bound: { ...bound, readsRecords },
});
const UNBOUNDED = ruleOf({ ceiling: undefined, held: undefined });
const PRIVATE_WRITER = ruleOf({ ceiling: Access.private, held: [readAction(Access.private)] });
const partOf = (label: string, id: string, level: AccessLevel): TPart => ({ label, id, fields: { [LEVEL]: level }, edges: [] });
const UNHELD = () => undefined;
/** The levels a merge of `part` alone is written at. */
const levelsOf = (part: TStatedPart, rule: TLevelRule, heldLevelOf: Parameters<typeof leveledUnit>[2]) =>
	leveledUnit({ verb: WRITE_VERB.merge, record: { label: part.label, id: part.id }, parts: [part], version: undefined }, rule, heldLevelOf).parts.map(
		({ fields }) => fields[LEVEL],
	);
const LEVEL_REFUSAL = expect.objectContaining({ refused: expect.objectContaining({ cause: REFUSAL_CAUSE.invalid, field: LEVEL }), remedy: { do: REMEDY.edit, field: LEVEL } });

/** A Note holds its text in a Body, and a Folder owns the Notes it embeds. */
const OWNS: TEdgeDeclaration = {
	ranges: [NOTE],
	owns: true,
	reference: false,
	functional: false,
	boundsLevel: false,
	recallBy: false,
	attributesWriter: false,
	observesActuality: false,
	composed: false,
};
const DECLARATIONS: Record<string, TPartDeclaration> = {
	[NOTE]: { id: "id", fields: new Set(["id", "says"]), lists: new Set(), required: new Set(), edges: {}, contents: [{ field: "says", mediaType: MEDIA_TYPE.plain }] },
	[FOLDER]: { id: "id", fields: new Set(["id"]), lists: new Set(), required: new Set(), edges: { holds: OWNS } },
};
const statedUnitOf = (node: TMergeNode) =>
	withBodies(
		unitParts(WRITE_VERB.merge, node, undefined, (label) => DECLARATIONS[label], undefined),
		(label) => DECLARATIONS[label],
	);
const partsOf = (node: TNode): readonly TPart[] => leveledUnit(statedUnitOf(node), UNBOUNDED, UNHELD).parts;

describe("the level a store checks of each part", () => {
	it("admits a part at the level it states, within its type's levels and the writer's bound", () => {
		expect(() => levelsOf(partOf(NOTE, "n1", Access.opened), UNBOUNDED, UNHELD)).not.toThrow();
		expect(() => levelsOf(partOf(NOTE, "n1", Access.private), PRIVATE_WRITER, UNHELD)).not.toThrow();
		expect(() => levelsOf(partOf("Undeclared", "u1", Access.public), SERVED_LEVELS, UNHELD), "what a site served, at the level it states").not.toThrow();
	});

	it("reads each level a merge keeps from the record that states it, a Body's from the record that holds its text", () => {
		const keeping: TMergeNode = {
			"@type": FOLDER,
			id: "f1",
			accessLevel: keptLevel(),
			holds: [{ "@type": NOTE, id: "n1", says: "a text", accessLevel: keptLevel(Access.opened) }],
		};
		const { parts } = leveledUnit(statedUnitOf(keeping), UNBOUNDED, ({ label }) => (label === FOLDER ? Access.private : undefined));
		expect(parts.map(({ label, fields }) => [label, fields[LEVEL]])).toEqual([
			[BODY_LABEL, Access.opened],
			[NOTE, Access.opened],
			[FOLDER, Access.private],
		]);
	});

	it("refuses a stated level above the writer's bound, and a level the part's type doesn't declare", () => {
		expect(() => levelsOf(partOf(NOTE, "n1", Access.public), PRIVATE_WRITER, UNHELD)).toThrow(writeAction(Access.public));
		expect(() => levelsOf(partOf(PUBLISHED, "p1", Access.private), UNBOUNDED, UNHELD)).toThrow(undeclaredLevelRefusal(PUBLISHED, Access.private, [Access.public]));
	});

	it("refuses a change of a held record's level where the writer doesn't hold the write action of the held level", () => {
		const heldPublic = () => Access.public;
		expect(() => levelsOf(partOf(NOTE, "n1", Access.private), PRIVATE_WRITER, heldPublic), "a private writer that states private on a public record").toThrow(
			writeAction(Access.public),
		);
		expect(() => levelsOf(partOf(NOTE, "n1", Access.private), UNBOUNDED, heldPublic), "a writer that may write at the held level").not.toThrow();
		expect(() => levelsOf(partOf(NOTE, "n1", Access.private), PRIVATE_WRITER, () => Access.private), "a level the record is held at").not.toThrow();
	});

	it("refuses a change of the level of a record its writer doesn't read, and a merge that keeps that level alone, as it does of an absent record", () => {
		const publicReader = ruleOf({ ceiling: Access.public, held: [readAction(Access.public)] });
		const otherTypes = ruleOf({ ceiling: Access.private, held: [readAction(Access.private), writeAction(Access.public)], reads: [FOLDER] });
		const withoutRead = ruleOf({ ceiling: undefined, held: [] }, false);
		const heldPrivate = () => Access.private;
		const refusal = unreadLevelRefusal({ label: NOTE, id: "n1" });
		const keeping = (level?: AccessLevel): TStatedPart => ({ ...partOf(NOTE, "n1", Access.public), fields: { [LEVEL]: { ...keptLevel(level), of: { label: NOTE, id: "n1" } } } });
		for (const rule of [publicReader, otherTypes, withoutRead]) {
			expect(() => levelsOf(partOf(NOTE, "n1", Access.public), rule, heldPrivate)).toThrow(refusal);
			for (const held of [heldPrivate, UNHELD]) expect(() => levelsOf(keeping(), rule, held)).toThrow(refusal);
			expect(levelsOf(keeping(Access.public), rule, heldPrivate), "a merge that states a level for an absent record keeps the held one").toEqual([Access.private]);
			expect(levelsOf(partOf(NOTE, "n1", Access.private), rule, heldPrivate), "a write at the held level").toEqual([Access.private]);
		}
		expect(levelsOf(partOf(NOTE, "n1", Access.public), UNBOUNDED, heldPrivate), "a writer that reads the record").toEqual([Access.public]);
	});

	it("compares an update of a record its writer doesn't read with an absent record's version, and a create with the held one", () => {
		const publicReader = ruleOf({ ceiling: Access.public, held: [readAction(Access.public)] });
		const unitOf = (verb: TWriteVerb) => ({ verb, record: { label: NOTE, id: "n1" }, parts: [], version: undefined });
		expect(comparesHeld(unitOf(WRITE_VERB.update), publicReader, Access.private)).toBe(false);
		expect(comparesHeld(unitOf(WRITE_VERB.update), publicReader, Access.public)).toBe(true);
		expect(comparesHeld(unitOf(WRITE_VERB.create), publicReader, Access.private)).toBe(true);
		expect(comparesHeld(unitOf(WRITE_VERB.create), publicReader, undefined)).toBe(false);
	});

	it("refuses a node that doesn't state its level with the cause and the remedy that name the level, an embedded owned node included", () => {
		// @ts-expect-error a node states the level its record is written at
		const unleveled: TNode = { "@type": NOTE, id: "n1" };
		expect(() => partsOf(unleveled)).toThrow(LEVEL_REFUSAL);
		expect(() => partsOf({ "@type": NOTE, id: "n1", [LEVEL]: null as unknown as AccessLevel })).toThrow(LEVEL_REFUSAL);
		expect(() => partsOf({ "@type": FOLDER, id: "f1", [LEVEL]: Access.private, holds: [{ "@type": NOTE, id: "n1" }] })).toThrow(LEVEL_REFUSAL);
	});

	it("writes a Body a record's content derives at the record's level", () => {
		const parts = partsOf({ "@type": NOTE, id: "n1", [LEVEL]: Access.opened, says: "hello" });
		expect(parts.map(({ label, fields }) => [label, fields[LEVEL]])).toEqual([
			[BODY_LABEL, Access.opened],
			[NOTE, Access.opened],
		]);
	});
});

describe("the record a unit wrote", () => {
	const NAMED = { label: NOTE, id: "n1" };

	it("states its id, the level of its part and the version it is given", () => {
		expect(writtenRecordOf(NAMED, [partOf(BODY_LABEL, "b1", Access.private), partOf(NOTE, "n1", Access.opened)], "7")).toEqual({
			id: "n1",
			accessLevel: Access.opened,
			version: "7",
		});
	});

	it("throws where the unit's parts don't hold the record", () => {
		expect(() => writtenRecordOf(NAMED, [partOf(NOTE, "n2", Access.opened)], "7")).toThrow(unitWithoutRecordRefusal(NAMED));
	});
});
