import { describe, it, expect } from "vitest";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { noteDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { catalogOf, type TCatalogSource } from "./catalog.js";
import { catalogOf as specCatalog } from "../../test/catalog-fixture.js";
import { AS_IN_REPLY_TO, expandedIri } from "@haibun/core/lib/domains/vocabularies.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";

const sourceOf = (concerns: TCatalogSource["concerns"]): TCatalogSource => ({ concerns, domains: {} });
const EMPTY = sourceOf({ persisted: {}, references: {}, targets: {} });

describe("the relations' definitions a catalog derives", () => {
	it("states the core relations' presentation and the RDFS relations", () => {
		const { definitions } = catalogOf(EMPTY);
		expect(definitions.hasBody?.presentation).toBe("body");
		expect(definitions.accessLevel?.presentation).toBe("governance");
		expect(definitions.name?.presentation).toBe("summary");
		expect(definitions.inReplyTo?.iri, "the absolute IRI a link opens").toBe(expandedIri(AS_IN_REPLY_TO));
		for (const rel of ["subPropertyOf", "label", "range", "icon", "presentation"]) expect(definitions[rel], rel).toBeDefined();
	});

	it("states each declared subPropertyOf link", () => {
		const { definitions } = catalogOf(EMPTY);
		for (const rel of ["wasInformedBy", "invalidated", "madeBySensor", "wasStartedBy"]) expect(definitions[rel]?.subPropertyOf, rel).toBe("inReplyTo");
	});
});

describe("the range of a field (HM17)", () => {
	const source = sourceOf(specCatalog({ types: ["Email"], rels: { Email: { messageId: "identifier", sender: "attributedTo", subject: "name" } } }));

	it("reads a field whose relation points at a record as an iri, and a named field as a literal", () => {
		expect(catalogOf(source).rangeOf("Email", "sender")).toBe("iri");
		expect(catalogOf(source).rangeOf("Email", "subject")).toBe("literal");
	});

	it("reads an edge's range from the relation the edge declares", () => {
		const withEdge = sourceOf(specCatalog({ types: ["Email", "Person"], rels: { Email: { sender: "attributedTo" } }, edgeRanges: { Email: { sender: ["Person"] } } }));
		expect(catalogOf(withEdge).type("Email")?.fields.sender).toBe("attributedTo");
		expect(catalogOf(withEdge).rangeOf("Email", "sender")).toBe("iri");
	});

	it("doesn't state a range for a field the type doesn't declare", () => {
		expect(catalogOf(source).rangeOf("Email", "undeclared")).toBeUndefined();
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
		expect(catalog.uiOfComponent("shu-example")).toEqual({ domainKey: "example", ui, source });
	});
});
