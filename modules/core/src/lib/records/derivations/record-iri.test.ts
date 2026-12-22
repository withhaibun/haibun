/**
 * A record's IRI and its inverse: the label in lower case and the id percent-encoded as an RFC 3986 path segment, and the address
 * the served context expands it to, which its instance serves the record at.
 */
import { describe, expect, it } from "vitest";
import { getJsonLdContext, iriIn, prefixClashRefusal } from "../../domains/hypermedia.js";
import * as z from "zod";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { Access, HAIBUN_NS, LinkRelations, RECORD_PREFIX, recordsAt, UNSERVED_RECORDS } from "../../domains/resources.js";
import { hasRecordAddress, recordAddress, recordIri, recordOfAddress, recordOfIri, recordServedAt } from "./record-iri.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { declareDomain } from "../../domains/declared-at.js";

/** An id holding each kind of character a path segment reserves, a space, a non-ASCII letter and a percent sign. */
const RESERVED_ID = "work/INBOX ?#[]@!$&'()*+,;=% é";

describe("recordIri", () => {
	it("names a record by its label in lower case and its id percent-encoded, and its inverse reads both back", () => {
		const iri = recordIri("Mailbox", RESERVED_ID);
		expect(iri).toBe("record:mailbox/work%2FINBOX%20%3F%23%5B%5D%40%21%24%26%27%28%29%2A%2B%2C%3B%3D%25%20%C3%A9");
		expect(recordOfIri(iri)).toEqual({ lowerLabel: "mailbox", id: RESERVED_ID });
	});

	it("names a record of a type a person named in their own words, whose label a path segment encodes too", () => {
		const iri = recordIri("Bread Recipe", "rye");
		expect(iri).toBe("record:bread%20recipe/rye");
		expect(recordOfIri(iri)).toEqual({ lowerLabel: "bread recipe", id: "rye" });
	});

	it("reads text without a label, with an id recordIri doesn't write, or with a scheme's path as undefined", () => {
		expect(recordOfIri("record:a")).toBeUndefined();
		expect(recordOfIri("record:mailbox/a b")).toBeUndefined();
		expect(recordOfIri("did:key:z6Mk/a")).toBeUndefined();
		expect(recordOfIri("record:mailbox/%FF"), "an escape that isn't text in UTF-8").toBeUndefined();
	});

	it("expands through the served context to the address its instance serves it at, which reads back as the record", () => {
		const records = recordsAt("https://records.example:8443/");
		const context = getJsonLdContext({}, HAIBUN_NS, records)["@context"];
		const address = recordAddress(records, "Mailbox", RESERVED_ID);
		expect(address).toBe("https://records.example:8443/records/mailbox/work%2FINBOX%20%3F%23%5B%5D%40%21%24%26%27%28%29%2A%2B%2C%3B%3D%25%20%C3%A9");
		expect(iriIn(context, recordIri("Mailbox", RESERVED_ID))).toBe(address);
		expect(new URL(address).href, "a URL parser leaves the address as it is").toBe(address);
		expect(recordOfAddress(records, address)).toEqual({ lowerLabel: "mailbox", id: RESERVED_ID });
	});

	it("reads another instance's address, and the records' own namespace, as undefined", () => {
		const records = recordsAt("https://records.example");
		expect(recordOfAddress(records, recordAddress(recordsAt("https://other.example"), "Mailbox", "a"))).toBeUndefined();
		expect(recordOfAddress(records, records.namespace)).toBeUndefined();
	});

	it("reads an address as the record that whichever instance serves there, with that instance's namespace", () => {
		const records = recordsAt("https://records.example:8443");
		expect(recordServedAt(recordAddress(records, "Mailbox", RESERVED_ID))).toEqual({ lowerLabel: "mailbox", id: RESERVED_ID, records });
	});

	it("reads an address outside an instance's records, a deeper path and another scheme's identifier as no record", () => {
		const elsewhere = [
			"https://records.example/records/",
			"https://records.example/pages/mailbox/a",
			"https://records.example/records/mailbox/a/b",
			"did:key:z6Mk",
			"record:mailbox/a",
		];
		for (const address of elsewhere) expect(recordServedAt(address), address).toBeUndefined();
	});

	it("gives an id of one or two dots no address, since a URL parser removes the segment and asks for another address", () => {
		const records = recordsAt("https://records.example");
		for (const id of [".", ".."]) {
			expect(hasRecordAddress(id), id).toBe(false);
			expect(new URL(recordAddress(records, "Mailbox", id)).href).not.toBe(recordAddress(records, "Mailbox", id));
		}
		for (const id of ["...", ".a", "a."]) {
			expect(hasRecordAddress(id), id).toBe(true);
			expect(new URL(recordAddress(records, "Mailbox", id)).href).toBe(recordAddress(records, "Mailbox", id));
		}
	});

	it("refuses records named under a prefix a type binds to its vocabulary", () => {
		const domains = mapDefinitionsToDomains(
			[
				declareDomain({
					selectors: ["note"],
					schema: z.object({ id: z.string(), generatedAtTime: z.string() }),
					description: "Note",
					topology: {
						persistedAs: "Note",
						id: "id",
						accessLevel: Access.private,
						namespaces: { [RECORD_PREFIX]: "https://vocabulary.example/" },
						properties: { id: LinkRelations.IDENTIFIER.rel },
					},
				}),
			],
			resolveOrigin,
		);
		expect(() => getJsonLdContext(domains, HAIBUN_NS, UNSERVED_RECORDS)).toThrow(
			prefixClashRefusal("Note", RECORD_PREFIX, "https://vocabulary.example/", UNSERVED_RECORDS.namespace),
		);
	});
});
