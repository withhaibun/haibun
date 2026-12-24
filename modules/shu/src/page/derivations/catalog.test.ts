import { describe, it, expect } from "vitest";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { noteDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { seqPathDomainDefinition } from "@haibun/core/lib/seq-path.js";
import { RECORDED_STATUS } from "@haibun/core/lib/domains/protocol.js";
import { catalogOf, edgeSubSearchRanges, edgeTargetLabels, enumValuesIn, rangeOf, categoryFields, typesAlong, uiDeclarationOfComponent, type TCatalogSource } from "./catalog.js";
import { catalogOf as specCatalog } from "../../test/catalog-fixture.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { AS_IN_REPLY_TO, expandedIri } from "@haibun/core/lib/domains/vocabularies.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";

const sourceOf = (concerns: TCatalogSource["concerns"]): TCatalogSource => ({ concerns, domains: {} });
const EMPTY = sourceOf({ persisted: {}, references: {}, targets: {} });

describe("the relations' definitions a catalog derives", () => {
	it("states the core relations' presentation and the RDFS relations", () => {
		const { propertyDefinitions } = catalogOf(EMPTY);
		expect(propertyDefinitions.hasBody?.presentation).toBe("body");
		expect(propertyDefinitions.accessLevel?.presentation).toBe("governance");
		expect(propertyDefinitions.name?.presentation).toBe("summary");
		expect(propertyDefinitions.inReplyTo?.iri, "the absolute IRI a link opens").toBe(expandedIri(AS_IN_REPLY_TO));
		for (const rel of ["subPropertyOf", "label", "range", "icon", "presentation"]) expect(propertyDefinitions[rel], rel).toBeDefined();
	});

	it("states each declared subPropertyOf link", () => {
		const { propertyDefinitions } = catalogOf(EMPTY);
		for (const rel of ["wasInformedBy", "invalidated", "madeBySensor", "wasStartedBy"]) expect(propertyDefinitions[rel]?.subPropertyOf, rel).toBe("inReplyTo");
	});
});

describe("the range of a field (HM17)", () => {
	const source = sourceOf(specCatalog({ types: ["Email"], rels: { Email: { messageId: "identifier", sender: "attributedTo", subject: "name" } } }));

	it("reads a field whose relation points at a record as an iri, and a named field as a literal", () => {
		expect(rangeOf(catalogOf(source), "Email", "sender")).toBe("iri");
		expect(rangeOf(catalogOf(source), "Email", "subject")).toBe("literal");
	});

	it("reads an edge's range from the relation the edge declares", () => {
		const withEdge = sourceOf(specCatalog({ types: ["Email", "Person"], rels: { Email: { sender: "attributedTo" } }, edgeRanges: { Email: { sender: ["Person"] } } }));
		expect(catalogOf(withEdge).fieldRels.Email?.sender).toBe("attributedTo");
		expect(rangeOf(catalogOf(withEdge), "Email", "sender")).toBe("iri");
	});

	it("doesn't state a range for a field the type doesn't declare", () => {
		expect(rangeOf(catalogOf(source), "Email", "undeclared")).toBeUndefined();
	});
});

describe("the types an edge may point at", () => {
	const spec = specCatalog({ types: ["Test", "Row"], rels: { Row: { result: "context" } }, edgeRanges: { Test: { result: ["Row"] } } });

	it("reads a name its source type declares a property as no edge, though another type declares an edge of that name", () => {
		const catalog = catalogOf(sourceOf(spec));
		expect(edgeTargetLabels(catalog, "result", "Test")).toEqual(["Row"]);
		expect(edgeTargetLabels(catalog, "result", "Row")).toBeUndefined();
		expect(edgeTargetLabels(catalog, "result", undefined), "a name read without its source type").toEqual(["Row"]);
	});
});

describe("one derivation per catalog (SH27)", () => {
	it("derives a catalog once across 1,000 reads", () => {
		const source = sourceOf(buildConcernCatalog(mapDefinitionsToDomains([noteDomainDefinition], resolveOrigin), []));
		const first = catalogOf(source);
		for (let read = 0; read < 1000; read++) expect(catalogOf(source)).toBe(first);
	});

	it("derives a new catalog again, by being new", () => {
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([noteDomainDefinition], resolveOrigin), []);
		expect(catalogOf(sourceOf(concerns))).not.toBe(catalogOf(sourceOf(concerns)));
	});
});

describe("a UI component's declaration", () => {
	it("keeps the declaring domain and its source link beside the presentation", () => {
		const ui = { component: "shu-example", summary: "Example", inspects: "An example", js: "/assets/shu-example.js" };
		const source = { package: "@haibun/shu", path: "modules/shu/src/example.ts", line: 12, href: "https://example.test/example.ts#L12" };
		const catalog = catalogOf({ concerns: { persisted: {}, references: {}, targets: {} }, domains: { example: { ui, _links: { source } } } });
		expect(uiDeclarationOfComponent(catalog, "shu-example")).toEqual({ domainKey: "example", ui, source });
	});
});

describe("the sub-search fields of a type", () => {
	const catalog = catalogOf(sourceOf(buildConcernCatalog(mapDefinitionsToDomains([seqPathDomainDefinition], resolveOrigin), [])));

	it("offers a field its schema states as an enum, with the enum's values, beside the fields it relates as context", () => {
		expect(categoryFields(catalog, "SeqPath")).toContain("actionStatus");
		expect(enumValuesIn(catalog, "SeqPath", "actionStatus")).toEqual(Object.values(RECORDED_STATUS));
		expect(categoryFields(catalog, "SeqPath"), "a context field stays").toContain("actuality");
		expect(enumValuesIn(catalog, "SeqPath", "actuality"), "a context field holds the values the records hold, not an enum's").toBeUndefined();
	});
});

describe("the records an edge reaches, as a sub-search field", () => {
	// The rule is the topology's: an Action offers the workers it assigns itself to and the rows it is part of, as any type
	// offers any edge whose range is one record type, with no case for a plan, an Action or an Agent.
	const source = sourceOf(
		specCatalog({
			types: ["Action", "Agent"],
			rels: { Action: { name: "name" }, Agent: { name: "name" } },
			edgeRanges: { Action: { agent: ["Agent"], isPartOf: ["Action"], requires: ["Action"], cites: ["Agent", "Action"] } },
		}),
	);
	const catalog = catalogOf(source);

	it("offers each edge to one record type as a sub-search field, by the type it reaches and the field that names such a record", () => {
		expect(categoryFields(catalog, "Action")).toEqual(["agent", "isPartOf", "requires"]);
		expect(edgeSubSearchRanges(catalog, "Action")).toEqual({
			agent: { range: "Agent", idField: "id", nameField: "name" },
			isPartOf: { range: "Action", idField: "id", nameField: "name" },
			requires: { range: "Action", idField: "id", nameField: "name" },
		});
	});

	it("states the category fields of every type, each once, as what a graph's nodes group by, beside none that may reach more than one type", () => {
		expect(catalog.categoryFieldLabels).toEqual(["agent", "isPartOf", "requires"]);
	});

	it("offers no sub-search for an edge that may reach more than one record type", () => {
		expect(categoryFields(catalog, "Action")).not.toContain("cites");
		expect(edgeSubSearchRanges(catalog, "Action")).not.toHaveProperty("cites");
	});
});

describe("the types a view reads with a type it shows", () => {
	const edge = (rel: string, target: string) => ({ rel, term: rel, targets: [target], open: false });

	it("are those of each edge beneath a relation the view reads, whatever the edge's name", () => {
		const edges = {
			repeatsBy: edge(LinkRelations.EVENT_SCHEDULE.rel, "Schedule"),
			requires: edge(LinkRelations.REQUIRES.rel, "Task"),
			about: edge(LinkRelations.CONTEXT.rel, "Topic"),
		};
		expect(typesAlong({ edges }, [LinkRelations.EVENT_SCHEDULE.rel, LinkRelations.INTERVAL_AFTER.rel])).toEqual(["Schedule", "Task"]);
	});
});
