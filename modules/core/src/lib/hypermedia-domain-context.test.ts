import { describe, it, expect } from "vitest";
import { hypermediaDomainFromContext, buildConcernCatalog } from "./domains/hypermedia.js";
import { Access, LinkRelations, REL_CONTEXT } from "./domains/resources.js";
import { toRegisteredDomain } from "./domains/domains.js";
import { fromJsonText } from "./domains/json-text.js";
import { XSD_INTEGER } from "./domains/vocabularies.js";

const iri = (rel: keyof typeof REL_CONTEXT) => REL_CONTEXT[rel];

describe("hypermediaDomainFromContext, declare a hypermedia domain from a JSON-LD @context", () => {
	it("builds the Ingredient topology + raw schema (recipe model)", () => {
		const { topology, schema } = hypermediaDomainFromContext(
			"Ingredient",
			{
				"@context": { id: "@id", name: iri(LinkRelations.NAME.rel), usedIn: { "@id": iri(LinkRelations.PART_OF.rel), range: "Recipe" } },
				"@queryable": ["name"],
				"@accessLevel": Access.private,
				"@disjointWith": ["Recipe"],
			},
			"features/recipes.feature",
		);
		expect(topology.id).toBe("id");
		expect(topology.disjointWith, "a declared disjointness names where it was declared").toEqual({ types: ["Recipe"], declaredIn: "features/recipes.feature" });
		expect(topology.accessLevel, "and stores its records at the level the declaration states").toBe(Access.private);
		expect(topology.properties.id).toBe(LinkRelations.IDENTIFIER.rel);
		expect(topology.properties.name).toBe(LinkRelations.NAME.rel);
		expect(topology.properties.generatedAtTime).toBe(LinkRelations.GENERATED_AT_TIME.rel); // auto-injected
		expect(topology.edges?.usedIn).toEqual({ range: "Recipe", rel: LinkRelations.PART_OF.rel });
		expect(topology.sortColumns).toEqual({ name: "TEXT" });
		// raw create data validates; generatedAtTime defaults; extras rejected (strict)
		expect(schema.safeParse({ id: "chickpeas", name: "Chickpeas" }).success).toBe(true);
		expect(schema.safeParse({ id: "x", name: "X", bogus: 1 }).success).toBe(false);
		// round-trips through the concern catalog (identifier + single-generatedAtTime invariants hold)
		const cat = buildConcernCatalog({
			ingredient: toRegisteredDomain({ selectors: ["ingredient"], schema: fromJsonText(schema), description: "An ingredient used in recipes.", topology, ui: { declared: true } }),
		});
		expect(cat.persisted.Ingredient?.idField).toBe("id");
		expect(cat.persisted.Ingredient?.edges.usedIn?.targets).toEqual(["Recipe"]);
	});

	it("requires an @id field: a type is invalid without an identifier", () => {
		expect(() => hypermediaDomainFromContext("Bad", { "@context": { name: iri(LinkRelations.NAME.rel) }, "@accessLevel": Access.private }, "a feature")).toThrow(/@id/);
	});

	it("types fields via @type (xsd:integer → number/BIGINT)", () => {
		const { topology, schema } = hypermediaDomainFromContext(
			"Item",
			{ "@context": { id: "@id", qty: { "@id": iri(LinkRelations.NAME.rel), "@type": XSD_INTEGER } }, "@queryable": ["qty"], "@accessLevel": Access.private },
			"a feature",
		);
		expect(schema.safeParse({ id: "a", qty: 3 }).success).toBe(true);
		expect(schema.safeParse({ id: "a", qty: "three" }).success).toBe(false);
		expect(topology.sortColumns?.qty).toBe("BIGINT");
	});

	it("refuses an @type it doesn't store, which would otherwise store as text", () => {
		const context = { id: "@id", qty: { "@id": iri(LinkRelations.NAME.rel), "@type": "xsd:integr" } };
		expect(() => hypermediaDomainFromContext("Item", { "@context": context, "@accessLevel": Access.private }, "a feature")).toThrow(/@type xsd:integr isn't one of the XSD types/);
	});

	it("refuses an @queryable field its @context doesn't declare", () => {
		const declaration = { "@context": { id: "@id", name: iri(LinkRelations.NAME.rel) }, "@queryable": ["title"], "@accessLevel": Access.private };
		expect(() => hypermediaDomainFromContext("Item", declaration, "a feature")).toThrow(/@queryable names title, which its @context doesn't declare/);
	});
});
