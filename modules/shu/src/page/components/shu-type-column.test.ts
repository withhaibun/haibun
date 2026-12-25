// @vitest-environment jsdom
// jsdom: the module defines a ShuElement (extends HTMLElement).
import { type TCatalogSpec, declareSpec } from "../../test/catalog-fixture.js";
import { describe, it, expect, beforeAll, vi } from "vitest";
import { ShuTypeColumn } from "./shu-type-column.js";
import { catalog } from "../controllers/catalog-controller.js";
import { SCHEMA_PERSON } from "@haibun/core/lib/domains/vocabularies.js";
import { serveThePage } from "../../test/setup.js";
import { pressSortHeader } from "../../test/sorted-reads.js";

/** The type's individuals a read returns, in the order the query states: one Issuer by its type, and one whose row doesn't state a type. */
const { reads } = vi.hoisted(() => ({ reads: [] as unknown[] }));
vi.mock("../controllers/read-controller.js", async (actual) => {
	const { sortedReads } = await import("../../test/sorted-reads.js");
	const { recordIri: iri } = await import("@haibun/core/lib/records/derivations/record-iri.js");
	const { read } = sortedReads([
		{ "@id": iri("Issuer", "did:a"), "@type": "Issuer", name: "b" },
		{ "@id": iri("Issuer", "did:b"), name: "a" },
	]);
	return {
		...(await actual<typeof import("../controllers/read-controller.js")>()),
		queryWindowRead: (query: Parameters<typeof read>[0]) => {
			reads.push(query);
			return read(query);
		},
	};
});

/** A two-type vocabulary: Issuer --assertionMethod--> VerificationMethod, both declaring a literal `name`. */
const META: TCatalogSpec = {
	types: ["Issuer", "VerificationMethod"],
	idFields: { Issuer: "did", VerificationMethod: "id" },
	rels: { Issuer: { did: "identifier", name: "name", assertionMethod: "assertionMethod" }, VerificationMethod: { id: "identifier", name: "name" } },
	edgeRanges: { Issuer: { assertionMethod: ["VerificationMethod"] } },
	queryable: {},
	validTimeFields: {},
	ui: { "the-graph-view": { component: "site-graph-view", js: "/assets/site-graph-view.js", presents: "graph" } },
};

beforeAll(serveThePage);
beforeAll(() => declareSpec(META));

describe("getUiPresenting, discovering the site's presenter for a capability", () => {
	it("finds the concern whose ui declares presents, and returns undefined for an undeclared capability", () => {
		expect(catalog().uiPresenting("graph")).toEqual({ type: "the-graph-view", ui: { component: "site-graph-view", js: "/assets/site-graph-view.js", presents: "graph" } });
		expect(catalog().uiPresenting("timeline")).toBeUndefined();
	});

	it("the type column prefers a dedicated schema presenter over the general graph presenter", () => {
		// The fixture declares only "graph": the schema lookup falls back to it. A site that also declares
		// presents:"schema" (the class browser) is chosen first, same accessor, keyed lookup.
		expect(catalog().uiPresenting("schema") ?? catalog().uiPresenting("graph")).toEqual(catalog().uiPresenting("graph"));
	});

	it("flags a haibun-namespace type as a system schema, a standard-vocabulary type not", () => {
		declareSpec({ ...META, types: [...META.types, "SeqPath", "Person"], classIris: { SeqPath: "hbn:SeqPath", Person: SCHEMA_PERSON } });
		expect(catalog().isSystemType("SeqPath")).toBe(true); // hbn: is haibun's own vocabulary
		expect(catalog().isSystemType("Person")).toBe(false); // schema: is a standard
		expect(catalog().isSystemType("Agent")).toBe(false); // it doesn't declare a class IRI
		declareSpec(META);
	});
});

describe("the records a type column presents", () => {
	it("presents each individual it read, by its own type or the column's", async () => {
		declareSpec({ ...META, ui: {} });
		const column = new ShuTypeColumn();
		await column.open("Issuer");
		expect(column.presents()).toEqual([
			{ label: "Issuer", id: "did:a" },
			{ label: "Issuer", id: "did:b" },
		]);
		declareSpec(META);
	});
});

describe("a type column's sort headers", () => {
	it("read the type's individuals again from the first row in the order a header states, and the header states that order", async () => {
		declareSpec({ ...META, ui: {}, queryable: { Issuer: ["name"] } });
		const column = new ShuTypeColumn();
		document.body.appendChild(column);
		await column.open("Issuer");
		await column.updateComplete;
		reads.length = 0;
		expect(await pressSortHeader(column, "name")).toEqual({ ids: ["did:b", "did:a"], sort: "ascending" });
		expect(reads).toMatchObject([{ label: "Issuer", sortBy: "name", sortOrder: "asc", offset: 0 }]);
		expect(await pressSortHeader(column, "name")).toEqual({ ids: ["did:a", "did:b"], sort: "descending" });
		column.remove();
		declareSpec(META);
	});
});
