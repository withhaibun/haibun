// @vitest-environment jsdom
/**
 * shu-record-stream renders the records of the index as cards and as threads. jsdom doesn't have a ResizeObserver, so the inner
 * <shu-virtual-column> renders every row, which lets these cases read each card, its slots, the order of a thread, a collapsed
 * branch and the selection a press makes.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { rendererLoaded } from "../controllers/markdown-renderer-controller.js";
import { newPage, rowsDrawn } from "../../test/setup.js";
import type { ShuMarkdown } from "./shu-markdown.js";
import { catalogOf, declareRegistry } from "../../test/catalog-fixture.js";
import { buildConcernCatalog, REPLIES_TALLY_LABEL } from "@haibun/core/lib/domains/hypermedia.js";
import { statedCount } from "../derivations/card-model.js";
import { ConcernCatalogModel } from "@haibun/core/lib/records/derivations/concern-type.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { Access, NOTE_LABEL, noteDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { bodyDomainDefinition } from "@haibun/core/lib/domains/resource-domains.js";
import { CARD_KEY, type TCardProjection } from "@haibun/core/lib/steps/domains/card-projection.js";
import "./shu-record-stream.js";
import type { ShuRecordStream } from "./shu-record-stream.js";
import type { ShuRecordCard } from "./shu-record-card.js";
import type { ShuRecordCounts } from "./shu-record-counts.js";
import { arrayWindowedSource } from "../derivations/windowed-source.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { anIndividual } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { currentSubjectState, dispatchSubjectEvent } from "../controllers/subject-controller.js";
import { INITIAL_SUBJECT } from "../machines/current-subject.js";
import { SCOPE, entryOf } from "../domains/current-subject.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { cardCountKey, SHU_TARGETS } from "../../domains/concern-targets.js";
import { CONCERN_ATTRIBUTE, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const NOTE = new ConcernCatalogModel(buildConcernCatalog(mapDefinitionsToDomains([noteDomainDefinition, bodyDomainDefinition], resolveOrigin), [])).requireType(NOTE_LABEL);
const REPLY = "narrate";

/** A Note that threads under `under`, with its card. */
const note = (id: string, under: string[], card: Partial<TCardProjection> = {}) => ({
	"@id": `record:note/${id}`,
	"@type": NOTE_LABEL,
	id,
	author: "https://site.test/actors/me",
	generatedAtTime: `2026-11-28T10:0${id.length}:00.000Z`,
	accessLevel: Access.unrestricted,
	[CARD_KEY]: {
		refs: {},
		body: { text: `the text of ${id}`, mediaType: "text/markdown", truncated: false, totalChars: 12 },
		threadParents: under.map((parent) => ({ id: parent, persistedAs: NOTE_LABEL, rel: REPLY, edgeLabel: REPLY, displayLabel: parent })),
		threadParentsTruncated: false,
		...card,
	},
});

async function mount(layout: "cards" | "thread", records: Record<string, unknown>[]): Promise<ShuRecordStream> {
	const stream = document.createElement(SHU_TAG.RECORD_STREAM) as ShuRecordStream;
	stream.type = NOTE;
	stream.layout = layout;
	document.body.appendChild(stream);
	stream.setSource(arrayWindowedSource(records, []));
	await settle(stream);
	return stream;
}

async function settle(stream: ShuRecordStream): Promise<void> {
	await rowsDrawn(stream);
	for (const card of cardsOf(stream)) {
		await card.updateComplete;
		await countsOf(card)?.updateComplete;
	}
}

/** The counts a card shows, through the element that renders them. */
const countsOf = (card: ShuRecordCard): ShuRecordCounts | null | undefined => card.shadowRoot?.querySelector<ShuRecordCounts>(SHU_TAG.RECORD_COUNTS);

const cardsOf = (stream: ShuRecordStream): ShuRecordCard[] => Array.from(stream.shadowRoot?.querySelectorAll(SHU_TAG.RECORD_CARD) ?? []) as ShuRecordCard[];
/** Returns the id of each card the stream shows, in order, after the depth of its record in its thread. */
const shown = (stream: ShuRecordStream): string[] => cardsOf(stream).map((card) => `${"·".repeat(card.place?.visualDepth ?? 0)}${card.model?.address.id}`);
const within = (card: ShuRecordCard, selector: string): HTMLElement => {
	const found = card.shadowRoot?.querySelector(selector);
	if (!(found instanceof HTMLElement)) throw new Error(`the card of ${card.model?.address.id} didn't render ${selector}`);
	return found;
};

describe("the records of the index as cards and threads", () => {
	// A selected card offers its record's steps, which the page reads from its registry.
	beforeEach(() => {
		newPage();
		declareRegistry({ steps: [], domains: {}, concerns: catalogOf({ types: [NOTE_LABEL] }), predicates: [] });
	});

	it("presents each record it holds, by its type and id, and a card presents the record it shows", async () => {
		const stream = await mount("cards", [note("a", []), note("bb", ["a"])]);
		expect(stream.presents()).toEqual([
			{ label: NOTE_LABEL, id: "a" },
			{ label: NOTE_LABEL, id: "bb" },
		]);
		expect(cardsOf(stream).map((card) => card.presents())).toEqual([[{ label: NOTE_LABEL, id: "a" }], [{ label: NOTE_LABEL, id: "bb" }]]);
	});

	it("shows a card for each record, with its body and the counts of its tallies", async () => {
		const stream = await mount("cards", [note("a", [], { tallies: { [REPLY]: { total: 2 } } }), note("bb", ["a"])]);
		expect(shown(stream)).toEqual(["a", "bb"]);
		const [first] = cardsOf(stream);
		if (first === undefined) throw new Error("the stream shows the first card");
		await rendererLoaded();
		const body = within(first, targetSelector(SHU_TARGETS["card-body"])).querySelector<ShuMarkdown>(SHU_TAG.MARKDOWN);
		await body?.updateComplete;
		expect(body?.shadowRoot?.textContent.trimStart(), "the body's markdown, rendered").toMatch(/^the text of a\b/);
		expect(
			countsOf(first)
				?.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["card-count"](cardCountKey(REPLY))))
				?.textContent.trim(),
		).toBe(statedCount(REPLIES_TALLY_LABEL, 2));
	});

	it("shows each group of a grouped tally by its value, and marks the group of the caller's own record", async () => {
		const reacted = {
			buckets: [
				{ key: "🎉", count: 2, mineId: "r1" },
				{ key: "😀", count: 1 },
			],
			total: 3,
			mineId: "r1",
		};
		const stream = await mount("cards", [note("a", [], { tallies: { [REPLY]: reacted } })]);
		const [card] = cardsOf(stream);
		if (card === undefined) throw new Error("the stream shows the card");
		// jsdom's attribute selector doesn't match an emoji, so each count is found by its key.
		const countOf = (key: string) => {
			const found = Array.from(countsOf(card)?.shadowRoot?.querySelectorAll(".count") ?? []).find((one) => one.getAttribute(CONCERN_ATTRIBUTE.key) === cardCountKey(REPLY, key));
			if (found === undefined) throw new Error(`the card doesn't show the group ${key}`);
			return found;
		};
		expect(countOf("🎉").textContent.trim()).toBe("🎉 2");
		expect(countOf("🎉").classList.contains("held")).toBe(true);
		expect(countOf("😀").classList.contains("held")).toBe(false);
	});

	it("threads each record under the record it threads under, and keeps a link to an off-page parent beside it", async () => {
		const stream = await mount("thread", [note("a", []), note("bb", ["a"]), note("ccc", ["bb", "gone"]), note("dddd", ["a"])]);
		expect(shown(stream)).toEqual(["a", "·bb", "··ccc", "·dddd"]);
		const [root] = cardsOf(stream);
		if (root === undefined) throw new Error("the stream shows a");
		expect(within(root, targetSelector(SHU_TARGETS["card-branch"]("a"))).textContent.trim(), "the replies a thread shows, counted once").toBe(statedCount(REPLIES_TALLY_LABEL, 3));
		const ccc = cardsOf(stream)[2];
		if (ccc === undefined) throw new Error("the stream shows ccc");
		expect(within(ccc, targetSelector(SHU_TARGETS["card-relation"])).textContent).toContain("gone");
	});

	it("hides the replies of a record whose branch a reader collapses, and shows them again", async () => {
		const stream = await mount("thread", [note("a", []), note("bb", ["a"]), note("ccc", ["bb"])]);
		const branchOf = (id: string) => {
			const card = cardsOf(stream).find((one) => one.model?.address.id === id);
			if (card === undefined) throw new Error(`the stream shows ${id}`);
			return within(card, targetSelector(SHU_TARGETS["card-branch"](id)));
		};
		branchOf("a").click();
		await settle(stream);
		expect(shown(stream)).toEqual(["a"]);
		branchOf("a").click();
		await settle(stream);
		expect(shown(stream)).toEqual(["a", "·bb", "··ccc"]);
	});

	it("selects a card's record on a press on the card, and follows a link inside the card alone", async () => {
		const stream = await mount("cards", [note("a", [])]);
		const presses: CustomEvent[] = [];
		stream.addEventListener(SHU_EVENT.ROW_CLICK, (e) => presses.push(e as CustomEvent));
		const [card] = cardsOf(stream);
		if (card === undefined) throw new Error("the stream shows the card");
		within(card, targetSelector(SHU_TARGETS.card("a"))).click();
		await settle(stream);
		expect(presses.map((press) => press.detail)).toEqual([{ individualId: "a", label: NOTE_LABEL, ctrlKey: false }]);
		expect(cardsOf(stream)[0]?.selected).toBe(true);
		const link = within(card, "a");
		link.addEventListener("click", (e) => e.preventDefault());
		link.click();
		expect(presses, "a press on the link to the author's origin").toHaveLength(1);
	});

	it("offers a record's own calls on its card where it alone is selected", async () => {
		const stream = await mount("cards", [note("a", []), note("bb", [])]);
		const offering = () =>
			cardsOf(stream)
				.filter((card) => card.shadowRoot?.querySelector(SHU_TAG.RECORD_STEPS))
				.map((card) => card.model?.address.id);
		stream.selectRecords(["a"]);
		await settle(stream);
		expect(offering()).toEqual(["a"]);
		stream.selectRecords(["a", "bb"]);
		await settle(stream);
		expect(cardsOf(stream).every((card) => card.selected)).toBe(true);
		expect(offering()).toEqual([]);
	});

	it("selects the card of a record another view activates, where the record is of its type", async () => {
		currentSubjectState.set(INITIAL_SUBJECT);
		const stream = await mount("thread", [note("a", []), note("bb", ["a"])]);
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: entryOf([anIndividual(NOTE_LABEL, "bb")], Access.confidential) });
		await settle(stream);
		expect(cardsOf(stream).map((card) => [card.model?.address.id, card.selected])).toEqual([
			["a", false],
			["bb", true],
		]);
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: entryOf([anIndividual("Email", "a")], Access.confidential) });
		await settle(stream);
		expect(cardsOf(stream).find((card) => card.selected)?.model?.address.id, "a record of another type leaves the selection").toBe("bb");
		currentSubjectState.set(INITIAL_SUBJECT);
	});

	it("selects the card of a record that was active before the stream was given its type, as at a reload with the record's column open", async () => {
		currentSubjectState.set(INITIAL_SUBJECT);
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: entryOf([anIndividual(NOTE_LABEL, "bb")], Access.confidential) });
		const stream = document.body.appendChild(document.createElement(SHU_TAG.RECORD_STREAM) as ShuRecordStream);
		stream.layout = "thread";
		await stream.updateComplete;
		stream.type = NOTE;
		stream.setSource(arrayWindowedSource([note("a", []), note("bb", ["a"])], []));
		await settle(stream);
		expect(cardsOf(stream).find((card) => card.selected)?.model?.address.id).toBe("bb");
		currentSubjectState.set(INITIAL_SUBJECT);
	});

	it("declares its cards as its items, moves among them by key, selects a focused card's record by Enter, and returns focus to the card by Escape", async () => {
		const stream = await mount("thread", [note("a", []), note("bb", ["a"])]);
		const presses: CustomEvent[] = [];
		stream.addEventListener(SHU_EVENT.ROW_CLICK, (e) => presses.push(e as CustomEvent));
		const [first, second] = cardsOf(stream);
		if (first === undefined || second === undefined) throw new Error("the stream shows both cards");
		const articleOf = (card: ShuRecordCard) => within(card, "article");
		expect(stream.items()).toEqual([articleOf(first), articleOf(second)]);
		expect(articleOf(first).tabIndex, "a card is reached through the column's one tab stop").toBe(-1);
		expect(await stream.itemAfterKey(articleOf(first), "ArrowDown"), "the arrow down moves to the next card").toBe(articleOf(second));
		expect(await stream.itemAfterKey(articleOf(second), "ArrowDown"), "past the last card, the reader stays").toBe(articleOf(second));
		expect(await stream.itemAfterKey(articleOf(second), "Home")).toBe(articleOf(first));
		const press = (target: HTMLElement, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, composed: true }));
		press(articleOf(second), "Enter");
		expect(presses.map((p) => p.detail.individualId)).toEqual(["bb"]);
		const link = within(first, "a");
		press(link, "Enter");
		expect(presses, "a key in a control the card holds stays with the control").toHaveLength(1);
		press(link, "Escape");
		expect(first.shadowRoot?.activeElement, "Escape returns focus to the card").toBe(articleOf(first));
	});

	it("threads the records it holds once its layout turns to threads, without a new source", async () => {
		const stream = await mount("cards", [note("a", []), note("bb", ["a"])]);
		stream.layout = "thread";
		await settle(stream);
		expect(shown(stream)).toEqual(["a", "·bb"]);
	});

	it("keeps an ancestor's rail in its own column past the deepest indent", async () => {
		// a has two replies, so the rail of its first reply's thread continues past each of that thread's records.
		const chain = Array.from({ length: 7 }, (_, n) => note(`c${n}`, [n === 0 ? "a" : `c${n - 1}`]));
		const stream = await mount("thread", [note("a", []), ...chain, note("zz", ["a"])]);
		const deepest = cardsOf(stream).find((card) => card.model?.address.id === "c6");
		if (deepest === undefined) throw new Error("the stream shows c6");
		const rails = Array.from(deepest.shadowRoot?.querySelectorAll(".rail") ?? []).map((rail) => rail.classList.contains("continues"));
		expect(rails[0], "the rail of a's first reply, which has a later sibling").toBe(true);
	});
});
