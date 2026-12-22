import { describe, expect, it } from "vitest";
import { resolveOrigin } from "../../adapters/source-files.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { HYPERMEDIA } from "../../domains/protocol.js";
import { readingDomainDefinition } from "../../domains/resource-domains.js";
import { Access, NOTE_LABEL, READING_LABEL, noteDomainDefinition } from "../../domains/resources.js";
import { CORRECTED_FIELD, STALE_FIELD, correctionRead, stalenessRead } from "../domains/individual-with-edges.js";
import { referenceTo } from "../domains/unit.js";
import { documentNode, partsOfDomains, recordDocument } from "./record-document.js";
import { recordIri } from "./record-iri.js";

const partOf = partsOfDomains(mapDefinitionsToDomains([readingDomainDefinition, noteDomainDefinition], resolveOrigin));
const reading = { "@type": READING_LABEL, id: "reading-1", accessLevel: Access.private, generatedAtTime: "2026-07-01T00:00:00.000Z", stated: ["one"] };
const LINKS = { self: { method: "Stepper-read", params: { id: reading.id } } };

describe("documentNode", () => {
	it("states a record's fields without the calls its type offers, which no record states", () => {
		expect(documentNode(partOf)({ ...reading, [HYPERMEDIA.LINKS]: LINKS })).toEqual(reading);
	});

	it("states a reference by the record IRI of its target, in a list and within a record it embeds", () => {
		const about = referenceTo(NOTE_LABEL, "https://example.org/a note");
		const named = { "@id": recordIri(NOTE_LABEL, "https://example.org/a note") };
		expect(documentNode(partOf)({ ...reading, about: [about], hasBody: { "@type": "Body", id: "b", about } })).toMatchObject({ about: [named], hasBody: { about: named } });
	});
});

describe("recordDocument", () => {
	const vertex = { "@context": "https://example.org/ns/context.jsonld", ...reading, [HYPERMEDIA.LINKS]: LINKS };

	it("states the record's node under its context, with the links its reader may follow", () => {
		expect(recordDocument(partOf, { vertex, stale: stalenessRead(undefined), corrected: correctionRead(undefined) })).toEqual(vertex);
	});

	it("states the invalidation and the correction that hold over the record", () => {
		const invalidation = { id: "invalidation-1" } as unknown as Parameters<typeof stalenessRead>[0];
		const correction = { id: "correction-1" } as unknown as Parameters<typeof correctionRead>[0];
		const document = recordDocument(partOf, { vertex, stale: stalenessRead(invalidation), corrected: correctionRead(correction) });
		expect(document).toMatchObject({ [STALE_FIELD]: invalidation, [CORRECTED_FIELD]: correction });
	});
});
