// @vitest-environment jsdom
/**
 * A post timeline shows a reply under the post it replies to, or each post flat, and keeps the layout the reader chose. A press of a
 * tally reacts or undoes the reader's own reaction, an emoji reacts with it, and a reply is sent where the post names. Each call follows
 * the step the timeline names, and the first page is read again after it.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Access, NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/typed-links.js";
import { setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";
import { SHU_TAG } from "../../domains/elements.js";
import { pagePreferences } from "../root.js";
import type { TPostTimeline, TPostTimelineEntry } from "../../domains/post-timeline.js";
import { FIRST_PAGE_AT_LEAST } from "../derivations/post-timeline.js";
import { ShuPostTimeline } from "./shu-post-timeline.js";
import "./shu-ref-element.js";

const IDS = SHU_TEST_IDS.POST_TIMELINE;
const CONTROLS = { read: "Fed-readTimeline", reply: "Fed-post", react: "Fed-react", undo: "Fed-undo" };
const PERSON = "Person";
const post = (id: string, extra: Partial<TPostTimelineEntry> = {}): TPostTimelineEntry => ({
	id,
	persistedAs: NOTE_LABEL,
	author: { id: "actor-a", name: "Ana", origin: "https://a.example", persistedAs: PERSON },
	published: "2026-11-27T10:00:00.000Z",
	text: `text of ${id}`,
	accessLevel: Access.public,
	replies: 0,
	tallies: [],
	...extra,
});
const TIMELINE: TPostTimeline = {
	entries: [
		post("r2", { inReplyTo: "r1" }),
		post("r1", { inReplyTo: "p1", tallies: [{ kind: "like", label: "Like", count: 1, mine: "like-1" }] }),
		post("p1", { replies: 1, replyTo: { target: "actor-a", accessLevel: Access.public }, group: { id: "g1", name: "Garden", persistedAs: "Group" } }),
	],
	before: "2026-11-27T09:00:00.000Z",
	controls: CONTROLS,
};

type TCall = { method: string; params: Record<string, unknown> };

describe("a post timeline", () => {
	let handle: TShuTestHandle;
	let calls: TCall[];
	let refused: string | undefined;
	beforeEach(() => {
		calls = [];
		refused = undefined;
		handle = setupShuTest({
			dispatch: (method, params) => {
				if (refused !== undefined) throw new Error(refused);
				calls.push({ method, params });
				if (method === CONTROLS.read) return params.before === undefined ? TIMELINE : { entries: [post("p0")], controls: CONTROLS };
				if (method === CONTROLS.react || method === CONTROLS.undo || method === CONTROLS.reply) return {};
				throw new Error(`unexpected ${method}`);
			},
		});
		declareSpec({ types: [NOTE_LABEL, PERSON], rels: { [NOTE_LABEL]: { author: "attributedTo" } }, edgeRanges: { [NOTE_LABEL]: { author: [PERSON] } } });
	});
	afterEach(() => {
		handle.teardown();
		document.body.innerHTML = "";
	});

	const opened = async (products: Record<string, unknown> = { ...TIMELINE, _type: "post-timeline" }): Promise<ShuPostTimeline> => {
		const view = document.body.appendChild(new ShuPostTimeline());
		view.openProducts(products);
		await view.updateComplete;
		return view;
	};
	const all = (view: ShuPostTimeline, id: string) => [...(view.shadowRoot?.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`) ?? [])];
	const one = (view: ShuPostTimeline, id: string, within?: Element): HTMLElement => {
		const found = (within ?? view.shadowRoot)?.querySelector<HTMLElement>(`[data-testid="${id}"]`);
		if (!found) throw new Error(`the timeline doesn't show ${id}`);
		return found;
	};
	const entry = (view: ShuPostTimeline, id: string): HTMLElement => {
		const found = all(view, IDS.ENTRY).find((el) => el.dataset.id === id);
		if (!found) throw new Error(`the timeline doesn't show the post ${id}`);
		return found;
	};
	/** The depth of each post shown, in the order shown. */
	const depths = (view: ShuPostTimeline) => all(view, IDS.ENTRY).map((el) => [el.dataset.id, ancestorsOf(el)]);
	const ancestorsOf = (el: Element): number => (el.parentElement?.closest(".indent") ? 1 + ancestorsOf(el.parentElement.closest(".indent") as Element) : 0);
	/** The cause of the refusal the timeline's failure shows. */
	const refusalIn = (view: ShuPostTimeline): string => {
		const shown = one(view, IDS.FAILURE).querySelector("shu-refusal") as (Element & { refusal?: { error: string } }) | null;
		if (shown?.refusal === undefined) throw new Error("the timeline's failure doesn't show a refusal");
		return shown.refusal.error;
	};
	const settled = async (view: ShuPostTimeline) => {
		await new Promise((resolve) => setTimeout(resolve, 0));
		await view.updateComplete;
	};

	it("nests each reply under the post it replies to, and shows each post flat in time order", async () => {
		const view = await opened();
		expect(depths(view)).toEqual([
			["p1", 0],
			["r1", 1],
			["r2", 2],
		]);
		all(view, IDS.MODE)
			.find((el) => el.dataset.mode === "flat")
			?.click();
		await view.updateComplete;
		expect(depths(view)).toEqual([
			["r2", 0],
			["r1", 0],
			["p1", 0],
		]);
		pagePreferences().flush();
		view.remove();
		const again = await opened();
		expect(depths(again), "the layout the reader chose is kept").toEqual([
			["r2", 0],
			["r1", 0],
			["p1", 0],
		]);
	});

	it("shows the page a column pane gives as its products", async () => {
		const view = document.body.appendChild(new ShuPostTimeline());
		view.products = { ...TIMELINE, _type: "post-timeline" };
		await view.updateComplete;
		expect(depths(view).map(([id]) => id)).toEqual(["p1", "r1", "r2"]);
	});

	it("links the author's, the group's and the post's records, and shows its text", async () => {
		const view = await opened();
		const p1 = entry(view, "p1");
		const author = one(view, IDS.AUTHOR, p1);
		expect([author.getAttribute("kind"), JSON.parse(author.getAttribute("linkTarget") ?? "{}")]).toEqual([REF_DENOTES.individual, { persistedAs: PERSON, id: "actor-a" }]);
		const note = [...p1.querySelectorAll("shu-ref")].map((ref) => JSON.parse(ref.getAttribute("linkTarget") ?? "{}"));
		expect(note).toContainEqual({ persistedAs: NOTE_LABEL, id: "p1" });
		expect(note, "the group's record").toContainEqual(expect.objectContaining({ persistedAs: "Group" }));
		expect(p1.textContent).toContain("in Garden");
		expect(p1.textContent).toContain("text of p1");
	});

	it("shows a Like and a boost on each post, the reader's own pressed, and reacts or undoes by the tally", async () => {
		const view = await opened();
		const tallies = all(view, IDS.TALLY).filter((el) => entry(view, "r1").contains(el));
		expect(tallies.map((el) => [el.dataset.kind, el.textContent?.trim(), el.getAttribute("aria-pressed")])).toEqual([
			["like", "Like 1", "true"],
			["announce", "Boost 0", "false"],
		]);
		const [like, boost] = tallies;
		if (like === undefined || boost === undefined) throw new Error("the post doesn't show its Like and its boost");
		like.click();
		await settled(view);
		boost.click();
		await settled(view);
		expect(calls.filter(({ method }) => method !== CONTROLS.read)).toEqual([
			{ method: CONTROLS.undo, params: { reaction: "like-1" } },
			{ method: CONTROLS.react, params: { note: "r1", kind: "announce" } },
		]);
		expect(
			calls.filter(({ method }) => method === CONTROLS.read).map(({ params }) => params),
			"the first page is read again after each call",
		).toEqual([{ count: FIRST_PAGE_AT_LEAST }, { count: FIRST_PAGE_AT_LEAST }]);
	});

	it("reacts with the emoji a reader enters", async () => {
		const view = await opened();
		const p1 = entry(view, "p1");
		(one(view, IDS.EMOJI, p1) as HTMLInputElement).value = "🎉";
		one(view, IDS.EMOJI, p1).closest("form")?.requestSubmit();
		await settled(view);
		expect(calls[0]).toEqual({ method: CONTROLS.react, params: { note: "p1", kind: "🎉" } });
	});

	it("replies to a post that names where a reply is sent, in reply to the post", async () => {
		const view = await opened();
		expect(entry(view, "r1").querySelector(`[data-testid="${IDS.REPLY}"]`), "a post without a reply target doesn't offer a reply").toBeNull();
		one(view, IDS.REPLY, entry(view, "p1")).click();
		await view.updateComplete;
		(one(view, IDS.REPLY_TEXT) as HTMLTextAreaElement).value = "welcome";
		one(view, IDS.REPLY_SEND).click();
		await settled(view);
		expect(calls[0]).toEqual({
			method: CONTROLS.reply,
			params: { prompt: "welcome", target: "actor-a", accessLevel: Access.public, context: { patterns: [], viewLd: [], session: "p1", inReplyTo: "p1" } },
		});
		expect(view.shadowRoot?.querySelector(`[data-testid="${IDS.REPLY_TEXT}"]`), "the reply form closes once the reply is sent").toBeNull();
	});

	it("appends the older page, read before the last post shown", async () => {
		const view = await opened();
		one(view, IDS.OLDER).click();
		await settled(view);
		expect(calls).toEqual([{ method: CONTROLS.read, params: { count: FIRST_PAGE_AT_LEAST, before: TIMELINE.before } }]);
		expect(all(view, IDS.ENTRY).map((el) => el.dataset.id)).toEqual(["p1", "r1", "r2", "p0"]);
		expect(view.shadowRoot?.querySelector(`[data-testid="${IDS.OLDER}"]`), "a page without an older page doesn't offer one").toBeNull();
	});

	it("shows a call's refusal", async () => {
		const view = await opened();
		refused = "the reaction was refused";
		one(view, IDS.TALLY).click();
		await settled(view);
		expect(refusalIn(view)).toContain(refused);
	});

	it("shows the refusal of products of another shape", async () => {
		const view = await opened({ entries: "none" });
		expect(refusalIn(view)).toContain(`<${SHU_TAG.POST_TIMELINE}> refuses the products its host gave`);
	});
});
