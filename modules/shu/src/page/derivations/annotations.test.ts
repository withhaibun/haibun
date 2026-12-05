import { LinkRelations, TAGGING_LABEL, noteAnnotation, type TAnnotationView, type TQuoteAnchor } from "@haibun/core/lib/domains/resources.js";
import { describe, it, expect } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { heldAnnotations, notesIn, recallRelOf, taggedConcept, toW3CAnnotations } from "./annotations.js";
import { alignTexts, renderedQuote } from "./text-alignment.js";

/** Places a quote in `text`, a text that renders as itself. */
const placedIn = (text: string) => (quote: TQuoteAnchor) => renderedQuote(alignTexts(text, text), quote);

const view = (over: Partial<TAnnotationView>): TAnnotationView => ({
	...noteAnnotation("c1", { specificResourceId: "sr1", exact: "the quote", source: "b1", sourceDigest: "digest-1" }),
	...over,
});

describe("toW3CAnnotations, anchoring shape for the annotator library", () => {
	it("emits BOTH a TextQuoteSelector and a computed TextPositionSelector (the library requires both to anchor)", () => {
		const text = "Anyone up for hiking this weekend?";
		const a = itemAt(toW3CAnnotations([view({ exact: "hiking this weekend", body: "note" })], "urn:msg", placedIn(text)), 0);
		expect(a.target.source).toBe("urn:msg");
		const [quote, position] = a.target.selector;
		expect(quote).toEqual({ type: "TextQuoteSelector", exact: "hiking this weekend" });
		expect(position).toEqual({ type: "TextPositionSelector", start: text.indexOf("hiking this weekend"), end: text.indexOf("hiking this weekend") + "hiking this weekend".length });
		expect(a.body).toEqual([{ type: "TextualBody", value: "note", format: "text/markdown" }]);
	});

	it("gives each passage a record links to an annotation of its own, as a record that cites two passages does", () => {
		const text = "Amara set halva in the case, then Amara set kulfi beside it.";
		const cites = { type: "Person", id: "amara", rel: LinkRelations.CITES_AS_EVIDENCE.rel };
		const placed = toW3CAnnotations(
			[view({ ...cites, specificResourceId: "sr-halva", exact: "set halva" }), view({ ...cites, specificResourceId: "sr-kulfi", exact: "set kulfi" })],
			"urn:msg",
			placedIn(text),
		);
		expect(new Set(placed.map(({ id }) => id)).size, "the annotator holds each by its own id").toBe(2);
		expect(
			placed.map(({ body }) => body),
			"a record without a text of its own holds an empty body, which the annotator reads",
		).toEqual([[], []]);
	});

	it("omits an annotation whose quote is absent from the rendered text: it cannot be highlighted, only listed", () => {
		expect(toW3CAnnotations([view({ exact: "not present here" })], "urn:msg", placedIn("some other text"))).toEqual([]);
	});

	it("uses prefix/suffix to disambiguate a repeated quote to the intended occurrence", () => {
		const text = "pay the fee. later, pay the fee again.";
		const a = itemAt(toW3CAnnotations([view({ exact: "pay the fee", prefix: "later, " })], "urn:msg", placedIn(text)), 0);
		expect(a.target.selector[1]).toEqual({
			type: "TextPositionSelector",
			start: text.indexOf("later, ") + "later, ".length,
			end: text.indexOf("later, ") + "later, ".length + "pay the fee".length,
		});
	});

	it("carries prefix/suffix on the quote selector when present", () => {
		const a = itemAt(toW3CAnnotations([view({ exact: "fee", prefix: "the ", suffix: "." })], "urn:msg", placedIn("the fee.")), 0);
		expect(a.target.selector[0]).toEqual({ type: "TextQuoteSelector", exact: "fee", prefix: "the ", suffix: "." });
	});
});

describe("notesIn, the notes of the Body a view shows", () => {
	const note = (noteId: string, source: string, sourceDigest: string): TAnnotationView =>
		noteAnnotation(noteId, { specificResourceId: `sr-${noteId}`, exact: "a passage", source, sourceDigest });

	it("holds a note on the Body as it reads current, a note on an earlier text of it stale, and leaves out a note on another Body", () => {
		const shown = { id: "b-1", digest: "now" };
		const { current, stale } = notesIn([note("c-1", "b-1", "now"), note("c-2", "b-1", "before"), note("c-3", "b-2", "now")], shown);
		expect(current.map(({ id }) => id)).toEqual(["c-1"]);
		expect(
			stale.map(({ id }) => id),
			"the Body changed after the note quoted it",
		).toEqual(["c-2"]);
	});
});

describe("a passage's taggings", () => {
	const tagging = (record: Record<string, unknown>) => view({ type: TAGGING_LABEL, id: "t1", rel: LinkRelations.TARGET.rel, record });

	it("name the concept each tags with, as a store states the edge, and an annotation of another type doesn't name one", () => {
		expect(taggedConcept(tagging({ hasBody: [{ "@id": "Concept:verified" }] })), "a list of one reference").toBe("verified");
		expect(taggedConcept(tagging({ hasBody: { "@id": "Concept:verified" } })), "a reference").toBe("verified");
		expect(taggedConcept(tagging({ hasBody: "verified" })), "the concept's id").toBe("verified");
		expect(taggedConcept(tagging({})), "a record that doesn't state its concept").toBeUndefined();
		expect(taggedConcept(view({ record: { hasBody: "b1" } })), "a note's body isn't a concept").toBeUndefined();
	});

	it("leave out a tagging that states when it stopped holding, and keep each other annotation", () => {
		const recalled = tagging({ hasBody: "verified", invalidatedAtTime: "2026-12-04T12:00:00.000Z" });
		const held = tagging({ hasBody: "reviewed" });
		expect(heldAnnotations([view({}), recalled, held])).toEqual([view({}), held]);
	});

	it("recall through the undo of the tally that counts the type's records, where the record's type declares one", () => {
		const tallies = [
			{ id: "likes", fromLabel: "Like", edgeRel: "object", label: "Likes", undoLink: "unlike" },
			{ id: "tags", fromLabel: TAGGING_LABEL, edgeRel: LinkRelations.TARGET.rel, label: "Tags", undoLink: "recallTag" },
		];
		expect(recallRelOf(tallies, TAGGING_LABEL)).toBe("recallTag");
		expect(recallRelOf(tallies, "Note"), "a type that a tally doesn't count").toBeUndefined();
	});
});
