import { describe, expect, it } from "vitest";
import { claimDeclarationError, claimKeyRefusal, claimUnrecalledRefusal, claimWithoutMakerRefusal, edgeReach, isPersisted } from "./domain-topology.js";
import { taggingDomainDefinition } from "./taxonomy-domains.js";
import { LinkRelations, NOTE_LABEL, RESOURCE_LABEL } from "./resources.js";

const { topology } = taggingDomainDefinition;
if (!isPersisted(topology)) throw new Error("Tagging declares a persisted topology");
const { [LinkRelations.INVALIDATED_AT_TIME.rel]: _recalledAt, ...unrecalled } = topology.properties;
const { [LinkRelations.ATTRIBUTED_TO.rel]: _maker, ...unattributed } = topology.edges ?? {};

describe("a type's claim declaration", () => {
	it("is accepted where its key names declared fields and edges, the type declares invalidatedAtTime and an edge declares recallBy", () => {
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
