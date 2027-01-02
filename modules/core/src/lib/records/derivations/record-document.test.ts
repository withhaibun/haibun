import { describe, expect, it } from "vitest";
import { resolveOrigin } from "../../adapters/source-files.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { HYPERMEDIA, VERDICT } from "../../domains/protocol.js";
import { readingDomainDefinition } from "../../domains/resource-domains.js";
import { Access, FACT_LABEL, isPersisted, NOTE_LABEL, READING_LABEL, noteDomainDefinition } from "../../domains/resources.js";
import { CORRECTED_FIELD, DERIVATION_UNREAD, MODEL_DERIVED_FIELD, STALE_FIELD, correctionRead, stalenessRead } from "../domains/individual-with-edges.js";
import { buildConcernCatalog } from "../../domains/hypermedia.js";
import { contextDocumentAddress, HAIBUN_NS } from "../../domains/resource-identity.js";
import { ConcernCatalogModel } from "./concern-type.js";
import { referenceTo } from "../domains/unit.js";
import { factDomainDefinition } from "../domains/facts.js";
import { JSON_VALUES } from "../../test/json-values.js";
import { documentNode, partsOfDomains, recordDocument, recordsDocument } from "./record-document.js";
import { recordIri } from "./record-iri.js";

const domains = mapDefinitionsToDomains([readingDomainDefinition, noteDomainDefinition], resolveOrigin);
const partOf = partsOfDomains(domains);
const reading = { "@type": READING_LABEL, id: "reading-1", accessLevel: Access.confidential, generatedAtTime: "2026-07-01T00:00:00.000Z", stated: ["one"] };
const LINKS = { self: { method: "Stepper-read", params: { id: reading.id } } };

describe("documentNode", () => {
	it("states a record's fields without the calls its type offers, which no record states", () => {
		expect(documentNode(partOf)({ ...reading, [HYPERMEDIA.LINKS]: LINKS })).toEqual(reading);
	});

	it("states the id of a record that a published context names by its id field once, as its @id", () => {
		const { topology } = readingDomainDefinition;
		if (!isPersisted(topology)) throw new Error("the Reading type is persisted");
		const conforming = { ...readingDomainDefinition, topology: { ...topology, standardContexts: ["https://standard.example/context"] } };
		const node = { "@id": recordIri(READING_LABEL, reading.id), ...reading };
		const { id: _id, ...named } = node;
		expect(documentNode(partsOfDomains(mapDefinitionsToDomains([conforming], resolveOrigin)))(node)).toEqual(named);
		expect(documentNode(partOf)(node), "a type that conforms to none").toEqual(node);
	});

	it("states a reference by the record IRI of its target, in a list and within a record it embeds", () => {
		const about = referenceTo(NOTE_LABEL, "https://example.org/a note");
		const named = { "@id": recordIri(NOTE_LABEL, "https://example.org/a note") };
		expect(documentNode(partOf)({ ...reading, about: [about], hasBody: { "@type": "Body", id: "b", about } })).toMatchObject({ about: [named], hasBody: { about: named } });
	});
});

describe("a field that holds any JSON", () => {
	const facts = mapDefinitionsToDomains([factDomainDefinition, noteDomainDefinition], resolveOrigin);
	const catalog = new ConcernCatalogModel(buildConcernCatalog(facts, []));

	it.each(JSON_VALUES.map((value) => [value]))("states %j as the record holds it, by the domains of a store and by the catalog a page reads", (value) => {
		const fact = { "@type": FACT_LABEL, id: "fact-1", value };
		expect(documentNode(partsOfDomains(facts))(fact)).toEqual(fact);
		expect(documentNode((label) => catalog.type(label)?.asNode)(fact)).toEqual(fact);
	});
});

describe("recordsDocument", () => {
	it("states the same nodes from the catalog a page reads as from the domains a store declares, under the address of their context", () => {
		const note = { "@id": recordIri(NOTE_LABEL, "n"), "@type": NOTE_LABEL, id: "n", attributedTo: "did:key:zWriter", inReplyTo: [referenceTo(NOTE_LABEL, "m")] };
		const catalog = new ConcernCatalogModel(buildConcernCatalog(domains, []));
		const context = contextDocumentAddress(HAIBUN_NS);
		const copied = recordsDocument((label) => catalog.type(label)?.asNode, context, [note, reading]);
		expect(copied).toEqual(recordsDocument(partOf, context, [note, reading]));
		expect(copied).toMatchObject({ "@context": context, "@graph": [{ inReplyTo: [{ "@id": recordIri(NOTE_LABEL, "m") }] }, reading] });
	});
});

describe("recordDocument", () => {
	const vertex = { "@context": "https://example.org/ns/context.jsonld", ...reading, [HYPERMEDIA.LINKS]: LINKS };

	it("states the record's node under its context, with the links its reader may follow", () => {
		expect(recordDocument(partOf, { vertex, stale: stalenessRead(undefined), corrected: correctionRead(undefined), modelDerived: { verdict: VERDICT.refuted } })).toEqual(vertex);
	});

	it("states the invalidation and the correction that hold over the record", () => {
		const invalidation = { id: "invalidation-1" } as unknown as Parameters<typeof stalenessRead>[0];
		const correction = { id: "correction-1" } as unknown as Parameters<typeof correctionRead>[0];
		const document = recordDocument(partOf, { vertex, stale: stalenessRead(invalidation), corrected: correctionRead(correction), modelDerived: { verdict: VERDICT.refuted } });
		expect(document).toMatchObject({ [STALE_FIELD]: invalidation, [CORRECTED_FIELD]: correction });
	});

	it("states that its reader can't read whether a model took part in the record, and nothing beside the record's link where the reader can", () => {
		const read = { vertex, stale: stalenessRead(undefined), corrected: correctionRead(undefined) };
		expect(recordDocument(partOf, { ...read, modelDerived: { verdict: VERDICT.proved, influences: [{ id: "influence-1", agent: "example:thinker" }] } })).toEqual(vertex);
		const unread = { verdict: VERDICT.unknown, unread: DERIVATION_UNREAD.unreadable };
		expect(recordDocument(partOf, { ...read, modelDerived: unread })).toEqual({ ...vertex, [MODEL_DERIVED_FIELD]: unread });
	});
});
