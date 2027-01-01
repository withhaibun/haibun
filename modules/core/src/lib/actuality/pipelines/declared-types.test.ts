/**
 * The refusals of a type's declaration: each states its cause and its remedy as data, and a declaration stated again of a registered
 * domain opens the registered type.
 */
import { undecidedFormRefusal } from "../../domains/property-forms.js";
import { describe, it, expect } from "vitest";
import { getDefaultWorld } from "../../test/lib.js";
import { DECLARATION_ISSUE, REGISTERED_DOMAIN, DECLARE_FIELD, TypeDeclarations } from "./declared-types.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { REMEDY } from "../../transport/domains/rpc-wire.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { RESERVED_FIELD_NAMES, reservedNamesRefusal } from "../../domains/declared-names.js";
import { extractQuadsFromEvents } from "../../steps/derivations/quad-events.js";
import { DOMAIN_LABEL } from "../../records/domains/domain-record.js";
import { Access, CLASS_LABEL, REL_CONTEXT, isPersisted } from "../../domains/resources.js";
import { ORIGIN_IN } from "../../domains/declared-at.js";
import { AStepper, declareSteps, type IHasCycles, type IStepperCycles } from "../../steps/domains/stepper.js";

const ORIGIN = { in: ORIGIN_IN.feature, path: "/features/types.feature", seqPath: "0.1" } as const;
const EDIT_SPEC = { do: REMEDY.edit, field: DECLARE_FIELD.spec };
const invalidSpec = (issue: string) => ({ cause: REFUSAL_CAUSE.invalid, field: DECLARE_FIELD.spec, issue });

describe("a type's declaration", () => {
	it("registers the type, and refuses it again with the remedy that opens the registered type", async () => {
		const world = getDefaultWorld({});
		expect((await new TypeDeclarations(world).declare("Recipe", "id, with name, stored at confidential", ORIGIN)).ok).toBe(true);
		expect(await new TypeDeclarations(world).declare("Recipe", "id, with name, stored at confidential", ORIGIN)).toMatchObject({
			ok: false,
			refused: { cause: REFUSAL_CAUSE.invalid, field: DECLARE_FIELD.domain, issue: REGISTERED_DOMAIN },
			remedy: typeCollectionRemedy("Recipe"),
		});
	});

	it("announces the records the store derives from it, each once, and nothing of a refused one", async () => {
		const world = getDefaultWorld({});
		const events: Record<string, unknown>[] = [];
		world.eventLogger.subscribe((event) => void events.push(event), { kinds: ["artifact"] });
		await new TypeDeclarations(world).declare("Recipe", "id, with author, stored at confidential", ORIGIN);
		expect(extractQuadsFromEvents(events)).toEqual([]);
		await new TypeDeclarations(world).declare("Recipe", "id, with name, stored at confidential", ORIGIN);
		expect(extractQuadsFromEvents(events).map(({ namedGraph, subject }) => [namedGraph, subject])).toEqual([
			[DOMAIN_LABEL, "recipe"],
			[CLASS_LABEL, "Recipe"],
		]);
	});

	it("registers a field stated as an address, and refuses its relation without the statement", async () => {
		const world = getDefaultWorld();
		expect(await new TypeDeclarations(world).declare("Recipe", "id, with author, stored at confidential", ORIGIN)).toMatchObject({
			ok: false,
			errorMessage: expect.stringContaining(undecidedFormRefusal("Recipe", ["author"])),
		});
		expect((await new TypeDeclarations(world).declare("Recipe", "id, with author as address, stored at confidential", ORIGIN)).ok).toBe(true);
	});

	it.each([
		["", DECLARATION_ISSUE.idField],
		["id, with nonesuch, stored at confidential", DECLARATION_ISSUE.unknownRelation],
		["id, with name as colour, stored at confidential", DECLARATION_ISSUE.unknownFieldType],
		["id, painted blue, stored at confidential", DECLARATION_ISSUE.unrecognizedClause],
		["id, with name", DECLARATION_ISSUE.storageLevel],
	])("refuses the prose declaration %j with the issue %s and the remedy that edits it", async (spec, issue) => {
		expect(await new TypeDeclarations(getDefaultWorld({})).declare("Recipe", spec, ORIGIN)).toMatchObject({ ok: false, refused: invalidSpec(issue), remedy: EDIT_SPEC });
	});

	it.each(RESERVED_FIELD_NAMES)("refuses a field a read compares named %s, which a store's table keeps for a column of its own, and registers nothing", async (name) => {
		const world = getDefaultWorld({});
		const spec = JSON.stringify({ "@context": { code: "@id", [name]: REL_CONTEXT.name }, "@queryable": [name], "@accessLevel": Access.confidential });
		expect(await new TypeDeclarations(world).declare("Recipe", spec, ORIGIN)).toMatchObject({
			ok: false,
			remedy: EDIT_SPEC,
			errorMessage: expect.stringContaining(reservedNamesRefusal("Recipe", [name])),
		});
		expect(world.domains.recipe).toBeUndefined();
	});

	it("is refused where a stepper's store can't hold it, before it registers, and a stepper reads the type among the registered ones", async () => {
		const reason = "the store holds a table of that name";
		const world = getDefaultWorld({});
		const read: string[] = [];
		class Store extends AStepper implements IHasCycles {
			description = "a store that holds one type";
			steps = declareSteps({});
			cycles: IStepperCycles = {
				declaringType: ({ label, domains }) => {
					read.push(...Object.values(domains).flatMap(({ topology }) => (isPersisted(topology) && topology.persistedAs === label ? [label] : [])));
					return label === "Recipe" ? Promise.reject(new Error(reason)) : Promise.resolve();
				},
			};
		}
		world.runtime.steppers = [new Store()];
		expect(await new TypeDeclarations(world).declare("Recipe", "id, with name, stored at confidential", ORIGIN)).toMatchObject({
			ok: false,
			refused: invalidSpec(reason),
			remedy: EDIT_SPEC,
		});
		expect(world.domains.recipe).toBeUndefined();
		expect((await new TypeDeclarations(world).declare("Cook", "id, with name, stored at confidential", ORIGIN)).ok).toBe(true);
		expect(read).toEqual(["Recipe", "Cook"]);
	});

	it("refuses a JSON-LD declaration its schema rejects at the field its issue names", async () => {
		expect(await new TypeDeclarations(getDefaultWorld({})).declare("Recipe", JSON.stringify({ "@context": 3 }), ORIGIN)).toMatchObject({
			ok: false,
			refused: { cause: REFUSAL_CAUSE.invalid, field: `${DECLARE_FIELD.spec}.@context` },
			remedy: { do: REMEDY.edit, field: `${DECLARE_FIELD.spec}.@context` },
		});
	});
});

describe("a declaration's origin", () => {
	it("is its feature's step, or the step of a call outside a feature", () => {
		expect(new TypeDeclarations(getDefaultWorld({})).originOf({ source: { path: ORIGIN.path }, seqPath: [0, 1] })).toEqual(ORIGIN);
		expect(new TypeDeclarations(getDefaultWorld({})).originOf({ source: undefined, seqPath: [2] })).toEqual({ in: ORIGIN_IN.call, seqPath: "2" });
	});
});
