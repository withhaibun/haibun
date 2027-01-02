import { MADE_HERE } from "../../domains/record-identity.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { clearKeyDocuments, registerContext } from "../../domains/jsonld-loader.js";
import { Access, HAIBUN_NS, LinkRelations } from "../../domains/resources.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { getJsonLdContext } from "../../domains/hypermedia.js";
import { datatypeOfField } from "../../domains/context-terms.js";
import { JSON_LD_JSON, NAMESPACE, XSD_BOOLEAN, XSD_DATE_TIME, XSD_INTEGER } from "../../domains/vocabularies.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { declareDomain } from "../../domains/declared-at.js";
import { resolveTermDefinitions } from "./term-definitions.js";

const STANDARD_CONTEXT = "urn:test:typed-context";
const TYPED = "Typed";
const STANDARD_TEXT_IRI = "http://example.org/standard-text";
/** A standard context that defines `standardTime` as an xsd:dateTime term and `localTime` as a plain term. */
const STANDARD_DOC = { "@context": { standardTime: { "@id": STANDARD_TEXT_IRI, "@type": `${NAMESPACE.xsd}dateTime` }, localTime: { "@id": STANDARD_TEXT_IRI } } };

const domains = mapDefinitionsToDomains(
	[
		declareDomain({
			selectors: ["typed"],
			schema: z.object({
				id: z.string(),
				startedAtTime: z.coerce.date(),
				count: z.number().int(),
				ratio: z.number(),
				active: z.boolean(),
				note: z.string(),
				standardTime: z.string(),
				localTime: z.coerce.date(),
			}),
			description: "A record with a field of each datatype",
			topology: {
				persistedAs: TYPED,
				identity: MADE_HERE,
				accessLevel: Access.confidential,
				id: "id",
				standardContexts: [STANDARD_CONTEXT],
				properties: {
					id: LinkRelations.IDENTIFIER.rel,
					startedAtTime: LinkRelations.STARTED_AT_TIME.rel,
					count: LinkRelations.TAG.rel,
					ratio: LinkRelations.TAG.rel,
					active: LinkRelations.TAG.rel,
					note: LinkRelations.NAME.rel,
					standardTime: LinkRelations.PUBLISHED.rel,
					localTime: LinkRelations.UPDATED.rel,
				},
			},
		}),
	],
	resolveOrigin,
);

describe("datatypeOfField", () => {
	it("states the datatype of a date-time, an integer, a boolean and a structured field, also where the field may be null, and no datatype for any other", () => {
		expect(datatypeOfField({ type: "string", format: "date-time" })).toBe(XSD_DATE_TIME);
		expect(datatypeOfField({ type: "integer" })).toBe(XSD_INTEGER);
		expect(datatypeOfField({ anyOf: [{ type: "boolean" }, { type: "null" }] })).toBe(XSD_BOOLEAN);
		expect(datatypeOfField({ type: "object" })).toBe(JSON_LD_JSON);
		expect(datatypeOfField({ anyOf: [{ type: "array", items: { type: "object" } }, { type: "null" }] }), "a list of structured values is one JSON literal").toBe(JSON_LD_JSON);
		expect(datatypeOfField({ oneOf: [{ type: "object" }, { type: "object" }] }), "one of several structured values").toBe(JSON_LD_JSON);
		expect(datatypeOfField({ description: "what a step returned" }), "any JSON").toBe(JSON_LD_JSON);
		expect([{ type: "string" }, { type: "number" }, { type: "array", items: { type: "integer" } }, { anyOf: [{ type: "integer" }, { type: "string" }] }, undefined]).toSatisfy(
			(fields: unknown[]) => fields.every((field) => datatypeOfField(field) === undefined),
		);
	});
});

describe("the served context's datatypes", () => {
	beforeEach(() => {
		clearKeyDocuments();
		registerContext(STANDARD_CONTEXT, STANDARD_DOC);
	});
	afterEach(() => clearKeyDocuments());

	it("coerces a declared field to the datatype its schema states, and leaves a text and a non-integer number field uncoerced", () => {
		const scoped = (getJsonLdContext(domains, HAIBUN_NS)["@context"][TYPED] as { "@context": [Record<string, { "@type"?: string }>] })["@context"][0];
		expect(["startedAtTime", "count", "active", "note", "ratio"].map((field) => scoped[field]?.["@type"])).toEqual([XSD_DATE_TIME, XSD_INTEGER, XSD_BOOLEAN, undefined, undefined]);
	});

	it("reads each datatype from the processed context, where a standard context's term replaces the field's own", async () => {
		const typed = (await resolveTermDefinitions(getJsonLdContext(domains, HAIBUN_NS)["@context"], [TYPED])).get(TYPED);
		expect(["startedAtTime", "count", "active", "note"].map((field) => typed?.get(field)?.datatype)).toEqual([
			`${NAMESPACE.xsd}dateTime`,
			`${NAMESPACE.xsd}integer`,
			`${NAMESPACE.xsd}boolean`,
			undefined,
		]);
		expect(typed?.get("standardTime")?.datatype, "a standard's datatype states a text field's").toBe(`${NAMESPACE.xsd}dateTime`);
		expect(typed?.get("localTime")?.datatype, "a standard's term without a datatype replaces the field's own").toBeUndefined();
	});
});
