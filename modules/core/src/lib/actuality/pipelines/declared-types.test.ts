/**
 * The refusals of a type's declaration: each states its cause and its remedy as data, and a declaration stated again of a registered
 * domain opens the registered type.
 */
import { undecidedFormRefusal } from "../../domains/property-forms.js";
import { describe, it, expect } from "vitest";
import { getDefaultWorld } from "../../test/lib.js";
import { DECLARATION_ISSUE, REGISTERED_DOMAIN, DECLARE_FIELD, declareType, originOf } from "./declared-types.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { REMEDY } from "../../transport/domains/rpc-wire.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { RESERVED_FIELD_NAMES, reservedNamesRefusal } from "../../domains/declared-names.js";
import { Access, REL_CONTEXT } from "../../domains/resources.js";
import { ORIGIN_IN } from "../../domains/declared-at.js";

const ORIGIN = { in: ORIGIN_IN.feature, path: "/features/types.feature", seqPath: "0.1" } as const;
const EDIT_SPEC = { do: REMEDY.edit, field: DECLARE_FIELD.spec };
const invalidSpec = (issue: string) => ({ cause: REFUSAL_CAUSE.invalid, field: DECLARE_FIELD.spec, issue });

describe("a type's declaration", () => {
	it("registers the type, and refuses it again with the remedy that opens the registered type", () => {
		const world = getDefaultWorld({});
		expect(declareType(world, "Recipe", "id, with name, stored at private", ORIGIN).ok).toBe(true);
		expect(declareType(world, "Recipe", "id, with name, stored at private", ORIGIN)).toMatchObject({
			ok: false,
			refused: { cause: REFUSAL_CAUSE.invalid, field: DECLARE_FIELD.domain, issue: REGISTERED_DOMAIN },
			remedy: typeCollectionRemedy("Recipe"),
		});
	});

	it("registers a field stated as an address, and refuses its relation without the statement", () => {
		const world = getDefaultWorld();
		expect(declareType(world, "Recipe", "id, with author, stored at private", ORIGIN)).toMatchObject({
			ok: false,
			errorMessage: expect.stringContaining(undecidedFormRefusal("Recipe", ["author"])),
		});
		expect(declareType(world, "Recipe", "id, with author as address, stored at private", ORIGIN).ok).toBe(true);
	});

	it.each([
		["", DECLARATION_ISSUE.idField],
		["id, with nonesuch, stored at private", DECLARATION_ISSUE.unknownRelation],
		["id, with name as colour, stored at private", DECLARATION_ISSUE.unknownFieldType],
		["id, painted blue, stored at private", DECLARATION_ISSUE.unrecognizedClause],
		["id, with name", DECLARATION_ISSUE.storageLevel],
	])("refuses the prose declaration %j with the issue %s and the remedy that edits it", (spec, issue) => {
		expect(declareType(getDefaultWorld({}), "Recipe", spec, ORIGIN)).toMatchObject({ ok: false, refused: invalidSpec(issue), remedy: EDIT_SPEC });
	});

	it.each(RESERVED_FIELD_NAMES)("refuses a field a read compares named %s, which a store's table keeps for a column of its own, and registers nothing", (name) => {
		const world = getDefaultWorld({});
		const spec = JSON.stringify({ "@context": { code: "@id", [name]: REL_CONTEXT.name }, "@queryable": [name], "@accessLevel": Access.private });
		expect(declareType(world, "Recipe", spec, ORIGIN)).toMatchObject({
			ok: false,
			remedy: EDIT_SPEC,
			errorMessage: expect.stringContaining(reservedNamesRefusal("Recipe", [name])),
		});
		expect(world.domains.recipe).toBeUndefined();
	});

	it("refuses a JSON-LD declaration its schema rejects at the field its issue names", () => {
		expect(declareType(getDefaultWorld({}), "Recipe", JSON.stringify({ "@context": 3 }), ORIGIN)).toMatchObject({
			ok: false,
			refused: { cause: REFUSAL_CAUSE.invalid, field: `${DECLARE_FIELD.spec}.@context` },
			remedy: { do: REMEDY.edit, field: `${DECLARE_FIELD.spec}.@context` },
		});
	});
});

describe("a declaration's origin", () => {
	it("is its feature's step, or the step of a call outside a feature", () => {
		expect(originOf(getDefaultWorld({}), { source: { path: ORIGIN.path }, seqPath: [0, 1] })).toEqual(ORIGIN);
		expect(originOf(getDefaultWorld({}), { source: undefined, seqPath: [2] })).toEqual({ in: ORIGIN_IN.call, seqPath: "2" });
	});
});
