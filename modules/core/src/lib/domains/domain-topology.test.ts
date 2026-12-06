import { describe, expect, it } from "vitest";
import { claimDeclarationError, isPersisted } from "./domain-topology.js";
import { taggingDomainDefinition } from "./taxonomy-domains.js";
import { LinkRelations } from "./resources.js";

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
		expect(claimDeclarationError({ ...topology, claim: { key: [] } })).toContain("names no field");
		expect(claimDeclarationError({ ...topology, claim: { key: ["undeclared"] } })).toContain("names undeclared");
		expect(claimDeclarationError({ ...topology, properties: unrecalled })).toContain(LinkRelations.INVALIDATED_AT_TIME.rel);
		expect(claimDeclarationError({ ...topology, edges: unattributed })).toContain("recallBy");
	});
});
