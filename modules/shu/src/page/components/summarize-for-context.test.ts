// @vitest-environment jsdom
import { LinkRelations, noteAnnotation, NOTE_AUTHOR_FIELD, NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
/**
 * summarizeForContext projections for the enriched content views: the linked data the chat harvest pulls from the
 * active pane. Seeds each view through its public API and calls the method directly (without a render), so this covers the
 * projection shape and the empty→null contract, not layout.
 */
import { describe, it, expect } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { ShuThreadColumn } from "./shu-thread-column.js";
import { catalogOf, declareCatalog, declareSpec, type TCatalogSpec } from "../../test/catalog-fixture.js";
import { ShuAnnotatedBody } from "./shu-annotated-body.js";
import { ShuProductView } from "./shu-product-view.js";
import { AS_COLLECTION, AS_DOCUMENT, AS_ORDERED_COLLECTION } from "@haibun/core/lib/domains/vocabularies.js";

/** Notes that reply to notes, as a type that threads by its reply edge declares them. */
const NOTE_REPLIES: TCatalogSpec = {
	types: ["Note"],
	rels: { Note: { inReplyTo: LinkRelations.IN_REPLY_TO.rel, answers: LinkRelations.IN_REPLY_TO.rel } },
	edgeRanges: { Note: { inReplyTo: ["Note"], answers: ["Note"] } },
};

describe("summarizeForContext, enriched view projections", () => {
	it("thread-column: an ordered collection of items with internal keys stripped and the reply surfaced", () => {
		declareSpec(NOTE_REPLIES);
		const el = new ShuThreadColumn();
		expect(el.summarizeForContext()).toBeNull(); // empty thread
		el.openItems(
			[
				{ "@id": "c1", "@type": "Note", body: "root" },
				{ "@id": "c2", "@type": "Note", body: "reply", _edges: [{ type: "inReplyTo", targetId: "c1" }] },
			],
			"Note",
		);
		const s = el.summarizeForContext() as { "@type": string; totalItems: number; items: Array<Record<string, unknown>> };
		expect(s["@type"]).toBe(AS_ORDERED_COLLECTION);
		expect(s.totalItems).toBe(2);
		expect(s.items[1]).toMatchObject({ "@id": "c2", body: "reply", inReplyTo: "c1" });
		expect("_edges" in itemAt(s.items, 1)).toBe(false);
	});

	it("thread-column: threads by the edges the type's index declares, in place of its reply edges", () => {
		const catalog = catalogOf(NOTE_REPLIES);
		const note = catalog.persisted.Note;
		if (note === undefined) throw new Error("the spec declares Note");
		declareCatalog({ ...catalog, persisted: { Note: { ...note, index: { threadEdges: ["answers"] } } } });
		const el = new ShuThreadColumn();
		el.openItems(
			[
				{ "@id": "c1", "@type": "Note", body: "root" },
				{
					"@id": "c2",
					"@type": "Note",
					body: "answer",
					_edges: [
						{ type: "answers", targetId: "c1" },
						{ type: "inReplyTo", targetId: "c9" },
					],
				},
			],
			"Note",
		);
		const s = el.summarizeForContext() as { items: Array<Record<string, unknown>> };
		expect(s.items[1]).toMatchObject({ "@id": "c2", inReplyTo: "c1" });
	});

	it("annotated-body: an as:Document carrying its content and each annotation's quote, note, and links", () => {
		const el = new ShuAnnotatedBody();
		expect(el.summarizeForContext()).toBeNull(); // without content
		el.content = "the body text";
		el.mediaType = "text/markdown";
		el.sourceId = "file:1";
		el.sourceLabel = "Notes";
		el.annotations = [
			noteAnnotation("a1", {
				specificResourceId: "sr1",
				exact: "body",
				body: "a note",
				record: { [NOTE_AUTHOR_FIELD]: "vid" },
				links: [{ exact: "elsewhere" }],
				source: "b1",
				sourceDigest: "digest-1",
			}),
		];
		const s = el.summarizeForContext() as { "@id": string; "@type": string; content: string; annotations: Array<Record<string, unknown>> };
		expect(s["@id"]).toBe("file:1");
		expect(s["@type"]).toBe(AS_DOCUMENT);
		expect(s.content).toBe("the body text");
		expect(s.annotations[0]).toEqual({
			type: NOTE_LABEL,
			rel: LinkRelations.TARGET.rel,
			exact: "body",
			note: "a note",
			author: "vid",
			record: { [NOTE_AUTHOR_FIELD]: "vid" },
			linksTo: ["elsewhere"],
		});
	});

	it("product-view: delegates to the mounted child, so the wrapper never blanks its subtree", () => {
		const el = new ShuProductView();
		expect(el.summarizeForContext()).toBeNull(); // a child isn't mounted
		const child = document.createElement("div") as HTMLElement & { summarizeForContext?: () => unknown };
		child.summarizeForContext = () => ({ "@id": "view:result-table", "@type": AS_COLLECTION });
		el.appendChild(child);
		expect(el.summarizeForContext()).toEqual({ "@id": "view:result-table", "@type": AS_COLLECTION });
	});
});
