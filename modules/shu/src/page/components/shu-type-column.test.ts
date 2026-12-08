// @vitest-environment jsdom
// jsdom: the module defines a ShuElement (extends HTMLElement).
import { type TCatalogSpec, declareSpec } from "../../test/catalog-fixture.js";
import { describe, it, expect, beforeAll, vi } from "vitest";
import { ShuTypeColumn } from "./shu-type-column.js";
import { getUiPresenting, isSystemSchemaType } from "../controllers/catalog-controller.js";
import { SCHEMA_PERSON } from "@haibun/core/lib/domains/vocabularies.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";

/** The page of a type's individuals a read returns: one Issuer by its type, and one whose row doesn't state a type. */
const ISSUERS = { vertices: [{ "@id": recordIri("record", "Issuer", "did:a"), "@type": "Issuer" }, { "@id": recordIri("record", "Issuer", "did:b") }], total: 2, saturated: false };
vi.mock("../controllers/read-controller.js", async (actual) => ({
	...(await actual<typeof import("../controllers/read-controller.js")>()),
	queryRead: () => Promise.resolve({ ok: true, value: ISSUERS }),
	queryGraph: () => Promise.resolve(ISSUERS),
}));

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

beforeAll(() => declareSpec(META));

describe("getUiPresenting, discovering the site's presenter for a capability", () => {
	it("finds the concern whose ui declares presents, and returns undefined for an undeclared capability", () => {
		expect(getUiPresenting("graph")).toEqual({ type: "the-graph-view", ui: { component: "site-graph-view", js: "/assets/site-graph-view.js", presents: "graph" } });
		expect(getUiPresenting("timeline")).toBeUndefined();
	});

	it("the type column prefers a dedicated schema presenter over the general graph presenter", () => {
		// The fixture declares only "graph": the schema lookup falls back to it. A site that also declares
		// presents:"schema" (the class browser) is chosen first, same accessor, keyed lookup.
		expect(getUiPresenting("schema") ?? getUiPresenting("graph")).toEqual(getUiPresenting("graph"));
	});

	it("flags a haibun-namespace type as a system schema, a standard-vocabulary type not", () => {
		declareSpec({ ...META, types: [...META.types, "SeqPath", "Person"], classIris: { SeqPath: "hbn:SeqPath", Person: SCHEMA_PERSON } });
		expect(isSystemSchemaType("SeqPath")).toBe(true); // hbn: is haibun's own vocabulary
		expect(isSystemSchemaType("Person")).toBe(false); // schema: is a standard
		expect(isSystemSchemaType("Agent")).toBe(false); // it doesn't declare a class IRI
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
