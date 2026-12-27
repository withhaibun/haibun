import { describe, expect, it } from "vitest";
import {
	claimDeclarationError,
	claimKeyRefusal,
	claimUnrecalledRefusal,
	claimWithoutMakerRefusal,
	edgeReach,
	isPersisted,
	MAKER,
	makersOf,
	PROPERTY_HOLDS,
	type THypermediaTopology,
} from "./domain-topology.js";
import { taggingDomainDefinition } from "./taxonomy-domains.js";
import { LinkRelations, NOTE_LABEL, RESOURCE_LABEL } from "./resources.js";

const { topology } = taggingDomainDefinition;
if (!isPersisted(topology)) throw new Error("Tagging declares a persisted topology");
const { [LinkRelations.INVALIDATED_AT_TIME.rel]: _recalledAt, ...unrecalled } = topology.properties;
const { [LinkRelations.ATTRIBUTED_TO.rel]: _maker, ...unattributed } = topology.edges ?? {};

describe("a type's claim declaration", () => {
	it("is accepted where its key names declared fields and edges, the type declares invalidatedAtTime and an edge declares removedByMaker", () => {
		expect(claimDeclarationError(topology)).toBeUndefined();
		expect(claimDeclarationError({ ...topology, claim: undefined }), "a type without a claim").toBeUndefined();
	});
	it("is refused where its key is empty or names an undeclared field, or the type can't be recalled or names no maker", () => {
		expect(claimDeclarationError({ ...topology, claim: { key: [] } })).toBe(claimKeyRefusal(topology.persistedAs, []));
		expect(claimDeclarationError({ ...topology, claim: { key: ["undeclared"] } })).toBe(claimKeyRefusal(topology.persistedAs, ["undeclared"]));
		expect(claimDeclarationError({ ...topology, properties: unrecalled })).toBe(claimUnrecalledRefusal(topology.persistedAs));
		expect(claimDeclarationError({ ...topology, edges: unattributed })).toBe(claimWithoutMakerRefusal(topology.persistedAs));
	});
});

describe("what an edge's ranges reach", () => {
	it("reaches each persisted type through Resource, and reaches only the persisted types a range names", () => {
		expect(edgeReach([RESOURCE_LABEL], [NOTE_LABEL, "File"])).toEqual({ reaches: [NOTE_LABEL, "File"], open: true });
		expect(edgeReach(["File"], ["File"])).toEqual({ reaches: ["File"], open: false });
	});
});

describe("who states a party that a field names", () => {
	type TFields = Pick<THypermediaTopology, "properties" | "edges">;
	const [REL, HOLDS] = [LinkRelations.ATTRIBUTED_TO.rel, PROPERTY_HOLDS.address];
	it("is declared by each field whose relation names a party, or the declaration doesn't compile", () => {
		const stated: TFields = {
			properties: { author: { rel: REL, holds: HOLDS, maker: MAKER.source }, title: LinkRelations.NAME.rel },
			edges: { from: { range: RESOURCE_LABEL, maker: MAKER.source }, by: { rel: REL, range: RESOURCE_LABEL, maker: MAKER.writer, removedByMaker: true } },
		};
		expect(makersOf(stated)).toEqual({ author: MAKER.source, from: MAKER.source, by: MAKER.writer });
		// @ts-expect-error a property under a relation that names a party states its maker
		const _property: TFields = { properties: { author: { rel: REL, holds: HOLDS } } };
		// @ts-expect-error a property that states such a relation alone states no maker
		const _relation: TFields = { properties: { author: REL } };
		// @ts-expect-error an edge under such a relation states its maker
		const _edge: TFields = { properties: {}, edges: { by: { rel: REL, range: RESOURCE_LABEL } } };
		// @ts-expect-error so does an edge whose key is a predicate of such a relation
		const _predicate: TFields = { properties: {}, edges: { from: { range: RESOURCE_LABEL } } };
		// @ts-expect-error a record is removed by its maker alone only where the maker is its writer
		const _removal: TFields = { properties: {}, edges: { by: { rel: REL, range: RESOURCE_LABEL, maker: MAKER.source, removedByMaker: true } } };
	});
});
