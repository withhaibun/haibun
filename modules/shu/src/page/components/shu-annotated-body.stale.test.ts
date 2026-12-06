import { LinkRelations, noteAnnotation, type TAnnotationView } from "@haibun/core/lib/domains/resources.js";
// @vitest-environment jsdom
/**
 * A note quotes its Body as the Body read when the note was written. Once the Body changes, the note is stale: the view shows it
 * where the text reads its quote still, marked modified with a link to its anchor, and lists it where the text doesn't.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import { ShuAnnotatedBody } from "./shu-annotated-body.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { annotationKindKey } from "../derivations/annotations.js";
import { AS_NOTE } from "@haibun/core/lib/domains/vocabularies.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

/** The Body the view shows, as it reads now. */
const SHOWN = { id: "b-1", digest: "now" };
const note = (noteId: string, sourceDigest: string): TAnnotationView =>
	noteAnnotation(noteId, { specificResourceId: `sr-${noteId}`, exact: "hiking", body: `note ${noteId}`, source: SHOWN.id, sourceDigest });

describe("shu-annotated-body's notes on an earlier text", () => {
	let el: ShuAnnotatedBody | undefined;
	beforeEach(() => {
		provideLayout();
		declareSpec({
			types: ["Person", "EntityRelation"],
			rels: { Person: { name: LinkRelations.NAME.rel }, EntityRelation: { predicate: LinkRelations.RDF_PREDICATE.rel, confidence: LinkRelations.TAG.rel } },
		});
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
	});
	// The text annotator's destroy() leaves its debounced redraws pending, some behind a promise, so they run here, while the
	// document they draw in exists.
	afterEach(async () => {
		el?.remove();
		el = undefined;
		await vi.runAllTimersAsync();
		vi.useRealTimers();
	});

	it("shows a note on an earlier text where the text reads its quote still, marked modified with a link to its anchor", async () => {
		el = new ShuAnnotatedBody();
		Object.assign(el, { content: "Anyone up for hiking this weekend?", mediaType: "text/plain", sourceId: "e1", sourceLabel: "Email", quoted: SHOWN });
		el.annotations = [note("c-1", SHOWN.digest), note("c-2", "before")];
		document.body.appendChild(el);
		await el.updateComplete;
		vi.advanceTimersByTime(80);
		await el.updateComplete;
		const cards = [...el.querySelectorAll(targetSelector(SHU_TARGETS["annotation-card"]))];
		expect(cards.map((card) => card.getAttribute("data-note-id")).sort()).toEqual(["c-1", "c-2"]);
		const modified = (id: string) => el?.querySelector(`[data-note-id="${id}"] ${targetSelector(SHU_TARGETS["annotation-card-modified"])}`);
		expect(modified("c-1"), "a current note isn't marked").toBeNull();
		expect(modified("c-2")?.textContent).toContain("The text was modified after this note quoted it.");
		const badge = modified("c-2")?.querySelector(targetSelector(SHU_TARGETS["annotation-stale-badge"]("c-2")));
		expect(badge?.getAttribute("aria-label"), "the badge states the note stale and why").toBe(`${BADGE_STATE.stale}: the Body changed after the note quoted it`);
		expect(el.querySelector(targetSelector(SHU_TARGETS["annotation-stale-notes"])), "a placed note isn't listed").toBeNull();
	});

	it("lists a note on an earlier text whose quote the text doesn't read now, with its mark and its quote", async () => {
		el = new ShuAnnotatedBody();
		Object.assign(el, { content: "Anyone up for a walk this weekend?", mediaType: "text/plain", sourceId: "e1", sourceLabel: "Email", quoted: SHOWN });
		el.annotations = [note("c-2", "before")];
		document.body.appendChild(el);
		await el.updateComplete;
		vi.advanceTimersByTime(80);
		await el.updateComplete;
		const stale = [...el.querySelectorAll(targetSelector(SHU_TARGETS["annotation-stale-note"]))];
		expect(stale.map((item) => item.getAttribute("data-note-id"))).toEqual(["c-2"]);
		expect(stale[0]?.querySelector(targetSelector(SHU_TARGETS["annotation-stale-badge"]("c-2")))?.textContent).toContain(BADGE_STATE.stale);
		expect(stale[0]?.textContent).toContain("“hiking”");
	});

	it("doesn't list a note when each note quotes the Body as it reads", async () => {
		el = new ShuAnnotatedBody();
		Object.assign(el, { content: "Anyone up for hiking this weekend?", mediaType: "text/plain", sourceId: "e1", sourceLabel: "Email", quoted: SHOWN });
		el.annotations = [note("c-1", SHOWN.digest)];
		document.body.appendChild(el);
		await el.updateComplete;
		expect(el.querySelector(targetSelector(SHU_TARGETS["annotation-stale-notes"]))).toBeNull();
	});

	it("keeps a declared ActivityStreams Note's body presentation when its stored type has another name", async () => {
		const type = "Comment";
		declareSpec({ types: [type], classIris: { [type]: AS_NOTE } });
		el = new ShuAnnotatedBody();
		Object.assign(el, { content: "Anyone up for hiking this weekend?", sourceId: "e1", sourceLabel: "Email", quoted: SHOWN });
		el.annotations = [{ ...note("c-1", SHOWN.digest), type }];
		document.body.appendChild(el);
		await el.updateComplete;
		await vi.runAllTimersAsync();
		await el.updateComplete;
		expect(el.querySelector(".annotation-card-body")?.textContent?.trim()).toBe("note c-1");
		expect(el.querySelector(".annotation-record")).toBeNull();
	});

	it("names non-Note records and their declared fields, and filters their cards, highlights, rail and stale list together", async () => {
		el = new ShuAnnotatedBody();
		const kind = { type: "Person", rel: LinkRelations.CITES_AS_EVIDENCE.rel };
		const person = { ...note("carol", SHOWN.digest), ...kind, record: { name: "Carol" } };
		const relation = { ...note("works-with", SHOWN.digest), type: "EntityRelation", rel: kind.rel, record: { predicate: "works with", confidence: 0.94 } };
		const stale = { ...person, id: "removed", sourceDigest: "before", exact: "an earlier passage" };
		Object.assign(el, { content: "Anyone up for hiking this weekend?", sourceId: "e1", sourceLabel: "Email", quoted: SHOWN, annotations: [person, relation, stale] });
		document.body.appendChild(el);
		await el.updateComplete;
		vi.advanceTimersByTime(80);
		await el.updateComplete;
		expect(el.querySelector(".annotation-record")?.textContent).toContain("Person Carol");
		expect(el.querySelector('[data-note-id="works-with"]')?.textContent).toContain("0.94");
		expect(el.querySelector(".annotation-kinds")?.textContent).toContain("Person · citesAsEvidence (2)");
		const personBox = [...el.querySelectorAll<HTMLInputElement>(".annotation-kinds input")].find((box) => box.dataset.annotationKind === annotationKindKey(kind));
		if (personBox === undefined) throw new Error("the Person kind doesn't have its checkbox");
		personBox.checked = false;
		personBox.dispatchEvent(new Event("change", { bubbles: true }));
		await el.updateComplete;
		vi.advanceTimersByTime(80);
		await el.updateComplete;
		expect([...el.querySelectorAll(targetSelector(SHU_TARGETS["annotation-card"]))].map((card) => card.getAttribute("data-note-id"))).toEqual(["works-with"]);
		expect(el.querySelector(targetSelector(SHU_TARGETS["annotation-stale-note"]))).toBeNull();
		const relationBox = [...el.querySelectorAll<HTMLInputElement>(".annotation-kinds input")].find((box) => box !== personBox);
		if (relationBox === undefined) throw new Error("the relation kind doesn't have its checkbox");
		relationBox.checked = false;
		relationBox.dispatchEvent(new Event("change", { bubbles: true }));
		await el.updateComplete;
		vi.advanceTimersByTime(80);
		await el.updateComplete;
		expect(el.querySelector(targetSelector(SHU_TARGETS["annotation-card"]))).toBeNull();
		expect(el.querySelector(targetSelector(SHU_TARGETS["annotation-highlight"]))).toBeNull();
		expect(el.querySelector<HTMLElement & { markers: readonly unknown[] }>("shu-scrollbar")?.markers).toEqual([]);
	});
});
