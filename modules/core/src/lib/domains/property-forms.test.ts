/** Tests that a type's declaration states the form of each field, and that one which doesn't is refused where the type is registered. */
import { MAKER } from "./domain-topology.js";
import { MADE_HERE } from "./record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { resolveOrigin } from "../adapters/source-files.js";
import { declareDomain } from "./declared-at.js";
import { toRegisteredDomain } from "./domains.js";
import {
	declaredFormsError,
	FIELD_FORM,
	fieldFormsOf,
	offeredCallFieldRefusal,
	strayIdentifierRefusal,
	undecidedFormRefusal,
	undeclaredTargets,
	unheldPropertyRefusal,
	unlinkedUrlRefusal,
} from "./property-forms.js";
import { Access, LinkRelations, PersistedVertexSchema, PROPERTY_HOLDS, type THypermediaTopology } from "./resources.js";
import { hbnTerm } from "./vocabularies.js";

const LABEL = "Parcel";
const TARGET = "Depot";
const ID = LinkRelations.IDENTIFIER.rel;

/** Returns the definition of a type with the fields of `shape`, whose topology adds `stated` to its id. */
const parcel = (shape: z.ZodRawShape, { properties, ...stated }: Partial<THypermediaTopology>) =>
	declareDomain({
		selectors: ["parcel"],
		schema: PersistedVertexSchema.extend({ id: z.string(), ...shape }),
		description: "A parcel.",
		topology: { persistedAs: LABEL, identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: { id: ID, ...properties }, ...stated },
	});

/** Registers the type, as an instance does. */
const registered = (...declared: Parameters<typeof parcel>) => toRegisteredDomain(parcel(...declared), resolveOrigin);

const text = z.string();

describe("the form of each field a type declares", () => {
	it("is stated for every field and edge, by its relation, its declaration and its schema", () => {
		const { topology, schema } = parcel(
			{ sender: text, courier: text, kind: z.enum(["schema:Parcel", "schema:Letter"]), label: text, sourcePath: text, weight: text, route: text },
			{
				identity: [{ key: ["label"] }],
				properties: {
					sender: { rel: LinkRelations.ATTRIBUTED_TO.rel, holds: PROPERTY_HOLDS.address, maker: MAKER.source },
					courier: { rel: LinkRelations.PERFORMED_BY.rel, holds: PROPERTY_HOLDS.unlinkedId, maker: MAKER.source },
					kind: LinkRelations.ADDITIONAL_TYPE.rel,
					label: ID,
					sourcePath: LinkRelations.SOURCE_PATH.rel,
					weight: LinkRelations.TAG.rel,
					route: LinkRelations.CONTEXT.rel,
				},
				edges: { storedAt: { rel: LinkRelations.PART_OF.rel, range: TARGET } },
			},
		);
		expect(fieldFormsOf({ topology: topology as THypermediaTopology, schema })).toEqual({
			id: FIELD_FORM.id,
			sender: FIELD_FORM.address,
			courier: FIELD_FORM.unlinkedId,
			kind: FIELD_FORM.term,
			label: FIELD_FORM.name,
			sourcePath: FIELD_FORM.source,
			weight: FIELD_FORM.text,
			route: FIELD_FORM.column,
			storedAt: `${FIELD_FORM.edge}: ${TARGET}`,
		});
	});

	it("is refused unstated where the relation reaches a resource", () => {
		const properties = { sender: { rel: LinkRelations.ATTRIBUTED_TO.rel, maker: MAKER.source } };
		expect(() => registered({ sender: text }, { properties })).toThrow(undecidedFormRefusal(LABEL, ["sender"]));
		const { topology, schema } = parcel({ sender: text }, { properties });
		expect(() => fieldFormsOf({ topology: topology as THypermediaTopology, schema }), "no form is written for a reviewer").toThrow(undecidedFormRefusal(LABEL, ["sender"]));
	});

	it("is refused as an identifier where it is neither the type's id, a field of its keys nor a name by a term of its own", () => {
		expect(() => registered({ code: text }, { properties: { code: ID } })).toThrow(strayIdentifierRefusal(LABEL, ["code"]));
		expect(() => registered({ code: text }, { properties: { code: ID }, identity: [{ key: ["code"] }] })).not.toThrow();
		expect(() => registered({ code: text }, { properties: { code: { rel: ID, iri: hbnTerm("parcelCode") } } })).not.toThrow();
	});

	it("is refused as text where the schema takes URLs alone, through its wrappers and lists", () => {
		const tracked = LinkRelations.TAG.rel;
		for (const field of [z.url(), z.url().optional(), z.array(z.url())])
			expect(() => registered({ tracked: field }, { properties: { tracked } })).toThrow(unlinkedUrlRefusal(LABEL, ["tracked"]));
		expect(() => registered({ tracked: z.url() }, { properties: { tracked: LinkRelations.URL.rel } })).not.toThrow();
	});

	it("is refused as a property where the schema has no field of its name, inherited names included", () => {
		for (const field of ["route", "constructor"])
			expect(() => registered({}, { properties: { [field]: LinkRelations.CONTEXT.rel } })).toThrow(unheldPropertyRefusal(LABEL, [field]));
	});

	it("is refused where a call the type offers names a field it doesn't declare", () => {
		const links = { track: { method: "ParcelStepper-track", params: ["id", "tracker"], summary: "track the parcel" } };
		const { topology, schema } = parcel({}, { links });
		expect(declaredFormsError({ topology: topology as THypermediaTopology, schema })).toBe(offeredCallFieldRefusal(LABEL, "track", ["tracker"]));
	});
});

describe("the types a repository's edges reach", () => {
	const reaching = (range: string) => registered({}, { edges: { storedAt: { rel: LinkRelations.PART_OF.rel, range } } });

	it("names each edge to a type that no declaration holds", () => {
		expect(undeclaredTargets([reaching(TARGET)])).toEqual([`${LABEL}.storedAt → ${TARGET}`]);
		expect(undeclaredTargets([reaching(LABEL)])).toEqual([]);
	});
});
