/**
 * The read of one record with what it offers its reader, over a store a test holds. The record's JSON-LD document is read by the jsonld
 * processor through the context the instance serves, so the test holds the document to what that processor reads and not to its keys.
 */
import { ITSELF, MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { getJsonLdContext } from "@haibun/core/lib/domains/hypermedia.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { HELD_WHILE, REFUSAL_CAUSE, REMEDY } from "@haibun/core/lib/domains/refusal.js";
import { typeCollectionRemedy } from "@haibun/core/lib/domains/references.js";
import {
	Access,
	HAIBUN_NS,
	HELD_BY,
	LinkRelations,
	contextDocumentAddress,
	recordsAt,
	type TDomainDefinition,
	type THypermediaTopology,
} from "@haibun/core/lib/domains/resources.js";
import { RECORD_REL } from "@haibun/core/lib/domains/call-links.js";
import { recordAddress, recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { quadsOfJsonLd } from "@haibun/core/lib/records/pipelines/rdf-projection.js";
import { OPEN_TEST_LEVELS, storeOfDomains, TEST_LEVELS, textFieldsOf } from "@haibun/core/lib/test/declared-types.js";
import { PAGE_ROWS } from "@haibun/core/lib/quad-types.js";
import { measureResponse, statedAgainst } from "@haibun/core/lib/test/response-size.js";
import { directStaleRecordsPorts } from "@haibun/core/lib/test/stale-records-ports.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { Representations } from "@haibun/core/lib/records/domains/representations.js";
import { dereference, fullIdIssue, jsonLdText, recordLinkBy, type TDereferenced, type TRecordCalls } from "./dereference.js";
import type { TCausedRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const [LETTER, ITEM, PASSING, PERSON, DIGESTED, FOLDER] = ["Letter", "Item", "Passing", "Correspondent", "Digested", "Folder"];
const HOLDS = LinkRelations.MENTIONS.rel;
const REPLY = LinkRelations.IN_REPLY_TO.rel;
const RECORDS = recordsAt("https://example.org");
const CALLS: TRecordCalls = { record: stepMethodName("Reader", "read"), query: stepMethodName("Reader", "query") };
const LEVEL = { accessLevel: Access.confidential } as const;

const NAMED = { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel };
const typed = (persistedAs: string, { properties = NAMED, ...topology }: Partial<THypermediaTopology> = {}): TDomainDefinition =>
	declareDomain({
		selectors: [`test-${persistedAs.toLowerCase()}`],
		schema: z.looseObject({ ...textFieldsOf(properties), id: z.string() }),
		description: `A ${persistedAs} a test reads`,
		topology: { persistedAs, identity: MADE_HERE, id: "id", accessLevel: Access.confidential, properties, ...topology },
	});
const DELIVER = "deliver";
const DEFINITIONS = [
	typed(LETTER, { edges: { [REPLY]: { rel: REPLY, range: LETTER, reference: true } } }),
	typed(ITEM, {
		edges: { [LinkRelations.PART_OF.rel]: { rel: LinkRelations.PART_OF.rel, range: ITEM } },
		properties: { ...NAMED, inbox: LinkRelations.URL.rel },
		links: { [DELIVER]: { method: stepMethodName("Post", "deliver"), params: ["name", "inbox"], template: "deliver {name} to {inbox}", summary: "Send this item" } },
	} as unknown as Partial<THypermediaTopology>),
	typed(PASSING, { heldBy: HELD_BY.inMemoryStore }),
	typed(PERSON, { identity: [{ named: "mailbox", by: ITSELF }], properties: { id: LinkRelations.IDENTIFIER.rel, mailbox: LinkRelations.NAME.rel } }),
	typed(DIGESTED, { identity: [{ key: ["name"] }] }),
	typed(FOLDER, { edges: { [HOLDS]: { rel: HOLDS, range: [LETTER, PERSON, DIGESTED], reference: true } } }),
];
const domains = mapDefinitionsToDomains(DEFINITIONS, resolveOrigin);

describe("dereference", () => {
	let store: ReturnType<typeof storeOfDomains>;
	beforeEach(() => {
		store = storeOfDomains(DEFINITIONS, TEST_LEVELS);
	});
	const read = (label: string, id: string, calls = CALLS) => dereference(directStaleRecordsPorts(store, domains), { label, id }, calls, HAIBUN_NS);
	const found = async (...asked: Parameters<typeof read>): Promise<TDereferenced> => {
		const result = await read(...asked);
		if ("refused" in result) throw new Error(`the read was refused: ${JSON.stringify(result.refused)}`);
		return result;
	};
	const refused = async (label: string, id: string): Promise<TCausedRefusal> => (await read(label, id)) as TCausedRefusal;
	const replied = async () => {
		await store.merge({ "@type": LETTER, id: "l-1", name: "first", ...LEVEL });
		await store.merge({ "@type": LETTER, id: "l/2", name: "second", ...LEVEL, [REPLY]: referenceTo(LETTER, "l-1") });
	};

	it("refuses a record's full @id naming the short id the read takes", async () => {
		const iri = recordIri(LETTER, "l/1");
		expect(await refused(LETTER, iri)).toEqual({
			refused: { cause: REFUSAL_CAUSE.invalid, field: "id", issue: fullIdIssue(iri, "l/1") },
			remedy: { do: REMEDY.edit, field: "id" },
		});
	});

	it("refuses a record it doesn't hold as unheld, with each record that names it and the collection of its type", async () => {
		await store.merge({ "@type": LETTER, id: "l-3", ...LEVEL, [REPLY]: referenceTo(LETTER, "l-outside") });
		const unheld = (id: string) => ({ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: LETTER, id } });
		const remedy = typeCollectionRemedy(LETTER);
		expect(await refused(LETTER, "l-absent")).toEqual({ refused: unheld("l-absent"), remedy });
		expect(await refused(LETTER, "l-outside")).toEqual({ refused: { ...unheld("l-outside"), namedBy: [{ record: { persistedAs: LETTER, id: "l-3" }, rel: REPLY }] }, remedy });
	});

	it("offers the call that creates a record it holds as a reference, with what the link states of the record: its id, and the key the id is the value of", async () => {
		const create = stepMethodName("Writer", "create");
		const calls: TRecordCalls = { ...CALLS, create: (label, data) => ({ method: create, params: { label, data } }) };
		const named = [referenceTo(LETTER, "l-outside"), referenceTo(PERSON, "ada@example.org"), referenceTo(DIGESTED, "d-1")];
		await store.merge({ "@type": FOLDER, id: "f-1", ...LEVEL, [HOLDS]: named });
		const remedyOf = async (label: string, id: string, offered = calls) => ((await read(label, id, offered)) as TCausedRefusal).remedy;
		expect(await remedyOf(LETTER, "l-outside")).toEqual({ do: REMEDY.call, step: create, params: { label: LETTER, data: { id: "l-outside" } } });
		expect(await remedyOf(PERSON, "ada@example.org")).toEqual({
			do: REMEDY.call,
			step: create,
			params: { label: PERSON, data: { id: "ada@example.org", mailbox: "ada@example.org" } },
		});
		expect(await remedyOf(DIGESTED, "d-1"), "an id that is a digest of fields the link doesn't state").toEqual(typeCollectionRemedy(DIGESTED));
		expect(await remedyOf(LETTER, "l-absent"), "a record nothing the reader reads names, as a confidential one is").toEqual(typeCollectionRemedy(LETTER));
		expect(await remedyOf(LETTER, "l-outside", CALLS), "a reader who may not create the record").toEqual(typeCollectionRemedy(LETTER));
	});

	it("refuses an unrestricted reader a confidential record that an unrestricted record names as it refuses an id nothing names, with the same remedy", async () => {
		store = storeOfDomains(DEFINITIONS, OPEN_TEST_LEVELS);
		const calls: TRecordCalls = { ...CALLS, create: (label, data) => ({ method: stepMethodName("Writer", "create"), params: { label, data } }) };
		await store.merge({ "@type": FOLDER, id: "f-1", accessLevel: Access.unrestricted, [HOLDS]: [referenceTo(LETTER, "l-kept")] });
		const publicly = (id: string) =>
			runInCall(callerAt({ held: [readAction(Access.unrestricted)], principal: undefined }), () => read(LETTER, id, calls)) as Promise<TCausedRefusal>;
		expect((await publicly("l-kept")).remedy, "while the store holds only the reference").toMatchObject({ do: REMEDY.call });
		await store.merge({ "@type": LETTER, id: "l-kept", accessLevel: Access.confidential });
		const unnamed = await publicly("l-absent");
		expect(await publicly("l-kept")).toEqual({ ...unnamed, refused: { ...unnamed.refused, ref: { persistedAs: LETTER, id: "l-kept" } } });
		expect(unnamed).toEqual({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: LETTER, id: "l-absent" } }, remedy: typeCollectionRemedy(LETTER) });
	});

	it("names a page of the records that name a record it doesn't hold, and states that there are others", async () => {
		for (let at = 0; at <= PAGE_ROWS; at++) await store.merge({ "@type": LETTER, id: `n-${at}`, ...LEVEL, [REPLY]: referenceTo(LETTER, "l-often") });
		const cause = (await refused(LETTER, "l-often")).refused;
		expect(cause).toMatchObject({ cause: REFUSAL_CAUSE.unheld, namedByMore: true });
		expect("namedBy" in cause && cause.namedBy).toHaveLength(PAGE_ROWS);
	});

	it("states that the records of a type the instance doesn't keep are those of the feature in progress", async () => {
		expect((await refused(PASSING, "p-1")).refused).toEqual({ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: PASSING, id: "p-1" }, heldWhile: HELD_WHILE.featureRuns });
	});

	it("states the context document's address, and the calls that read the record again, its type's records and each record its edges reach", async () => {
		await replied();
		const { vertex, edges } = await found(LETTER, "l/2");
		expect(vertex["@context"], "the address of the context document, not the document").toBe(contextDocumentAddress(HAIBUN_NS));
		expect(Object.keys(vertex._links)).toEqual([RECORD_REL.self, RECORD_REL.collection]);
		expect(vertex._links.self).toEqual(recordLinkBy(CALLS.record, { label: LETTER, id: "l/2" }));
		expect(vertex._links.collection).toMatchObject({ method: CALLS.query, params: { query: { label: LETTER } } });
		const reached = itemAt(
			edges.filter(({ type }) => type === REPLY),
			0,
		);
		expect(reached.target._links).toEqual({ self: recordLinkBy(CALLS.record, { label: LETTER, id: "l-1" }) });
	});

	it("links the read of the record in its type's own format, for a type that has one", async () => {
		await replied();
		const calls: TRecordCalls = { ...CALLS, representations: new Representations([{ persistedAs: LETTER, mediaType: MEDIA_TYPE.n3, text: () => Promise.resolve("") }]) };
		expect((await found(LETTER, "l-1", calls)).vertex._links.alternate).toEqual({ method: CALLS.record, params: { label: LETTER, id: "l-1", format: MEDIA_TYPE.n3 } });
	});

	it("offers the changes the instance's own calls state, given the edges the type declares as replies", async () => {
		await replied();
		const edit = { method: stepMethodName("Writer", "update") };
		const { vertex } = await found(LETTER, "l-1", { ...CALLS, changes: (_record, replies) => Object.fromEntries([["edit", edit], ...replies.map((rel) => [rel, edit])]) });
		expect(vertex._links).toMatchObject({ edit, [REPLY]: edit });
	});

	it("fills an offered call from the record, and from the whole it is part of where the record doesn't state a value", async () => {
		await store.merge({ "@type": ITEM, id: "whole", name: "a parcel", ...LEVEL });
		await store.merge({ "@type": ITEM, id: "part", inbox: "https://example.org/inbox", ...LEVEL, [LinkRelations.PART_OF.rel]: referenceTo(ITEM, "whole") });
		expect((await found(ITEM, "part")).vertex._links[DELIVER]?.params).toEqual({ name: "a parcel", inbox: "https://example.org/inbox" });
		expect((await found(ITEM, "whole")).vertex._links[DELIVER], "a call whose values nothing states isn't offered").toBeUndefined();
	});

	it("states a document from which a JSON-LD processor reads the record at its address, its fields and the addresses its edges reach", async () => {
		await replied();
		const document = JSON.parse(jsonLdText(domains, await found(LETTER, "l/2")));
		const quads = await quadsOfJsonLd({ ...document, "@context": getJsonLdContext(domains, HAIBUN_NS, RECORDS)["@context"] });
		expect(new Set(quads.map(({ subject }) => subject.value)), "each statement is the record's own").toEqual(new Set([recordAddress(RECORDS, LETTER, "l/2")]));
		const objects = quads.map(({ object }) => object.value);
		expect(objects).toEqual(expect.arrayContaining(["second", recordAddress(RECORDS, LETTER, "l-1")]));
		expect(objects, "a call isn't a statement of the record").not.toContain(CALLS.record);
	});

	it("sends one record and no copy of the context, within the bound of a record's own bytes", async () => {
		await replied();
		const bound = { bytes: 1_600, repeats: 0 };
		const sent = statedAgainst("a dereferenced record with one edge", measureResponse(await found(LETTER, "l/2")), bound);
		expect(sent.bytes, sent.message).toBeLessThanOrEqual(bound.bytes);
		expect(sent.repeats, sent.message).toBeLessThanOrEqual(bound.repeats);
	});
});
