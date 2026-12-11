import { describe, it, expect, beforeEach } from "vitest";
import type { QuadStore } from "./steps/pipelines/quad-store.js";
import {
	BODY_LABEL,
	NOTE_LABEL,
	noteDomainDefinition,
	FRAGMENT_SELECTOR_LABEL,
	READING_LABEL,
	LinkRelations,
	SPECIFIC_RESOURCE_LABEL,
	TEXT_QUOTE_SELECTOR_LABEL,
	AccessQuery,
	Access,
} from "./domains/resources.js";
import {
	bodyDomainDefinition,
	fragmentSelectorDomainDefinition,
	readingDomainDefinition,
	specificResourceDomainDefinition,
	textQuoteSelectorDomainDefinition,
} from "./domains/resource-domains.js";
import { createNote, readTypedLinks, readingIdFor } from "./records/pipelines/discourse-writes.js";
import { bodyIdOf, DEFAULT_BODY_KIND } from "./records/derivations/bodies.js";
import { MEDIA_TYPE } from "./domains/media-types.js";
import { readUpTo, recordOf } from "./records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "./domains/hypermedia.js";
import { declaredTypeOf, testStepRecord, storeDeclaring, TEST_LEVELS } from "./test/declared-types.js";
import * as z from "zod";
import { FRAGMENT_SPEC } from "./domains/media-fragments.js";
import type { TLinkVocabulary } from "./mdld/domains/typed-links.js";
import { itemAt } from "./domains/item-at.js";
import { referenceTo } from "./records/domains/unit.js";

// A registered fixture type, as a consumer would declare one. Statements connect records of registered types only.
const REPORT = "FieldReport";
/** The content field that holds a report's text. */
const REPORT_TEXT = { field: "text", mediaType: MEDIA_TYPE.markdown };
const TYPES = new Set([REPORT, NOTE_LABEL, BODY_LABEL, SPECIFIC_RESOURCE_LABEL, TEXT_QUOTE_SELECTOR_LABEL, READING_LABEL]);
/** The types the derivation writes and reads, declared so the store reads their records: core's as core declares them, and the
 *  fixture type with the relations its links state. */
const DECLARED = Object.fromEntries([
	...[
		noteDomainDefinition,
		bodyDomainDefinition,
		specificResourceDomainDefinition,
		textQuoteSelectorDomainDefinition,
		fragmentSelectorDomainDefinition,
		readingDomainDefinition,
	].map(declaredTypeOf),
	[
		REPORT,
		{ relations: { [LinkRelations.CITES.rel]: [REPORT, SPECIFIC_RESOURCE_LABEL], [LinkRelations.MENTIONS.rel]: [REPORT, SPECIFIC_RESOURCE_LABEL] }, contents: [REPORT_TEXT] },
	],
]);
/** The text each report holds as its Body, which the links' quotes read. */
/** The time each record a test writes is generated at. */
const READ_AT = "2026-07-01T00:00:00.000Z";
const REPORT_BODY = "A report shall be signed. It holds a clause, and then a later clause.";
/** The Body that holds the text of the report `id`. */
const reportBody = (id: string): string => bodyIdOf(id, DEFAULT_BODY_KIND, [REPORT_TEXT]);
const vocab: TLinkVocabulary = {
	relRange: (rel) => Object.values(LinkRelations).find((e) => e.rel === rel && !(e as { abstract?: boolean }).abstract)?.range,
	isType: (name) => TYPES.has(name),
	types: () => [...TYPES],
	typeOf: (name) => (TYPES.has(name) ? { levels: [Access.private], id: "id", instrumentation: false, fieldOf: () => undefined, rangeOf: () => undefined } : undefined),
	locatedAt: () => undefined,
};

/** The store as the derivation writes it: every edge is a quad in the subject's own named graph. */
const edgesOf = async (store: QuadStore, subject: string, rel: string) => (await store.query({ subject, predicate: rel })).map((q) => String(q.object));

describe("readTypedLinks", () => {
	let store: QuadStore;
	const source = { label: REPORT, id: "report-1" };

	beforeEach(async () => {
		store = storeDeclaring(DECLARED, TEST_LEVELS);
		// A statement is made about a record that exists, so every record a test's text refers to is here first.
		for (const id of [source.id, "spec-1", "gone-1", "stays-1", "by-hand-1"])
			await store.merge({ accessLevel: Access.private, "@type": REPORT, id, generatedAtTime: READ_AT, text: REPORT_BODY });
	});

	it("states a link between two records as an edge", async () => {
		await readTypedLinks(store, vocab, source, "See [the specification](#FieldReport:spec-1).", READ_AT);
		expect(await edgesOf(store, source.id, LinkRelations.MENTIONS.rel)).toEqual(["spec-1"]);
	});

	it("makes a typed citation an edge to the passage's anchor, labelled by the link text", async () => {
		await readTypedLinks(store, vocab, source, "This [the signing rule:citesAsEvidence](#FieldReport:spec-1:~:text=shall%20be%20signed).", READ_AT);
		const cited = await edgesOf(store, source.id, LinkRelations.CITES_AS_EVIDENCE.rel);
		expect(cited).toHaveLength(1);
		const anchor = await recordOf(store, SPECIFIC_RESOURCE_LABEL, itemAt(cited, 0), AccessQuery.all);
		expect(anchor?.label).toBe("the signing rule");
		const selectorIds = await edgesOf(store, itemAt(cited, 0), LinkRelations.HAS_SELECTOR.rel);
		const selector = await recordOf(store, TEXT_QUOTE_SELECTOR_LABEL, itemAt(selectorIds, 0), AccessQuery.all);
		expect(selector?.exact).toBe("shall be signed");
		expect(await edgesOf(store, itemAt(cited, 0), LinkRelations.HAS_SOURCE.rel), "the anchor's source is the Body that holds the quoted text").toEqual([reportBody("spec-1")]);
	});

	it("makes a typed citation of a page an edge to the page's anchor, located by a FragmentSelector", async () => {
		await readTypedLinks(store, vocab, source, "This [the table:cites](#FieldReport:spec-1:~:page=12).", READ_AT);
		const cited = itemAt(await edgesOf(store, source.id, LinkRelations.CITES.rel), 0);
		const selectorId = itemAt(await edgesOf(store, cited, LinkRelations.HAS_SELECTOR.rel), 0);
		const selector = await recordOf(store, FRAGMENT_SELECTOR_LABEL, selectorId, AccessQuery.all);
		expect(selector, "the page, as RFC 8118 writes it").toMatchObject({ conformsTo: FRAGMENT_SPEC.pdf, value: "page=12" });
		expect(await edgesOf(store, cited, LinkRelations.HAS_SOURCE.rel)).toEqual([reportBody("spec-1")]);
	});

	it("records the reading, what it read, and the step that read it", async () => {
		await readTypedLinks(store, vocab, source, "See [the specification](#FieldReport:spec-1).", READ_AT, { seqPath: "0.1.2" });
		const derivationId = readingIdFor(REPORT, source.id);
		const reading = await recordOf(store, READING_LABEL, derivationId, AccessQuery.all);
		expect(reading?.seqPath).toBe("0.1.2");
		expect(await edgesOf(store, derivationId, LinkRelations.USED.rel)).toEqual([source.id]);
		const [stated] = z.array(z.string()).parse(reading?.stated);
		expect(JSON.parse(stated ?? "{}")).toMatchObject({ kind: "edge", rel: LinkRelations.MENTIONS.rel, o: "spec-1" });
	});

	it("doesn't derive an anchor for an untyped reference to a passage: navigation stays in the link, the edge is record-level", async () => {
		await readTypedLinks(store, vocab, source, "Also [§12.1.2](#FieldReport:spec-1:~:text=a%20clause).", READ_AT);
		expect(await edgesOf(store, source.id, LinkRelations.MENTIONS.rel)).toEqual(["spec-1"]);
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: SPECIFIC_RESOURCE_LABEL }, MAX_PAGE_ROWS)).toHaveLength(0);
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: TEXT_QUOTE_SELECTOR_LABEL }, MAX_PAGE_ROWS)).toHaveLength(0);
	});

	it("marks the anchors it writes with the reading that generated them", async () => {
		await readTypedLinks(store, vocab, source, "[that clause:cites](#FieldReport:spec-1:~:text=a%20clause)", READ_AT);
		const anchorId = itemAt(await edgesOf(store, source.id, LinkRelations.CITES.rel), 0);
		expect(await edgesOf(store, anchorId, LinkRelations.WAS_GENERATED_BY.rel)).toEqual([readingIdFor(REPORT, source.id)]);
	});

	it("retracts exactly the previous reading when the text is rewritten", async () => {
		await readTypedLinks(store, vocab, source, "[the old one:cites](#FieldReport:gone-1) and [that clause:cites](#FieldReport:spec-1:~:text=a%20clause)", READ_AT);
		await store.merge({ accessLevel: Access.private, "@type": REPORT, "@id": source.id, [LinkRelations.MENTIONS.rel]: referenceTo(REPORT, "by-hand-1") });
		await readTypedLinks(store, vocab, source, "[the one that stays:cites](#FieldReport:stays-1)", READ_AT);
		expect(await edgesOf(store, source.id, LinkRelations.CITES.rel)).toEqual(["stays-1"]);
		expect(await edgesOf(store, source.id, LinkRelations.MENTIONS.rel)).toEqual(["by-hand-1"]);
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: SPECIFIC_RESOURCE_LABEL }, MAX_PAGE_ROWS)).toHaveLength(0);
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: TEXT_QUOTE_SELECTOR_LABEL }, MAX_PAGE_ROWS)).toHaveLength(0);
	});

	it("states the same facts when the same text is read again", async () => {
		const text = "[the specification:cites](#FieldReport:spec-1)";
		await readTypedLinks(store, vocab, source, text, READ_AT);
		await readTypedLinks(store, vocab, source, text, READ_AT);
		expect(await edgesOf(store, source.id, LinkRelations.CITES.rel)).toEqual(["spec-1"]);
	});

	it("doesn't leave a reading for a text that doesn't state a fact", async () => {
		await readTypedLinks(store, vocab, source, "Plain prose with no links.", READ_AT);
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: READING_LABEL }, MAX_PAGE_ROWS)).toHaveLength(0);
	});

	it("doesn't state a fact for an untyped link to a record that is not here", async () => {
		await readTypedLinks(store, vocab, source, "See [an absent one](#FieldReport:absent-1).", READ_AT);
		expect(await edgesOf(store, source.id, LinkRelations.MENTIONS.rel)).toEqual([]);
	});
});

describe("a note's own links", () => {
	it("states a cross-record link from the note that made it", async () => {
		const store = storeDeclaring(DECLARED, TEST_LEVELS);
		await store.merge({ accessLevel: Access.private, "@type": REPORT, id: "spec-1", generatedAtTime: READ_AT, text: REPORT_BODY });
		const link = "Contradicts [a later clause:linksTo](#FieldReport:spec-1:~:text=a%20later%20clause).";
		const noteId = await createNote(store, vocab, { author: "did:example:reviewer", step: testStepRecord("0.1"), at: READ_AT, accessLevel: Access.private }, link);
		const anchorId = itemAt(await edgesOf(store, noteId, LinkRelations.LINKS_TO.rel), 0);
		expect(await edgesOf(store, anchorId, LinkRelations.HAS_SOURCE.rel)).toEqual([reportBody("spec-1")]);
	});
});

describe("a Note's Body", () => {
	it("is named by the rule that names a record's Body from its declaration", async () => {
		const store = storeDeclaring(DECLARED, TEST_LEVELS);
		const noteId = await createNote(store, vocab, { author: "did:example:reviewer", step: testStepRecord("0.1"), at: READ_AT, accessLevel: Access.private }, "A *note*.");
		const bodyId = `body-${noteId}-${DEFAULT_BODY_KIND}-text-markdown`;
		expect(await edgesOf(store, noteId, LinkRelations.HAS_BODY.rel)).toEqual([bodyId]);
		expect(await recordOf(store, BODY_LABEL, bodyId, AccessQuery.all)).toMatchObject({ content: "A *note*.", mediaType: MEDIA_TYPE.markdown });
	});
});
