// @vitest-environment jsdom
/**
 * A selected card's counts are controls: a press adds the caller's record of a count where the caller doesn't hold one, and removes
 * it where the caller does, each through the record's link, which the card provides through RecordContext, with its one open input
 * filled. A waypoint's call takes the value in its open placeholder, with the time of the press. A count whose step the page doesn't
 * hold the action of is shown locked.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "./shu-record-card.js";
import type { ShuRecordCard } from "./shu-record-card.js";
import { statedCount, type TCardModel } from "../derivations/card-model.js";
import { REPLIES_TALLY_LABEL } from "@haibun/core/lib/domains/hypermedia.js";
import { expectedAccess, recordAccess } from "../derivations/access.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { stepsShown, serveThePage, newPage, TestConduit } from "../../test/setup.js";
import { authorityPort } from "../authority/controllers/page-authority-controller.js";
import { catalogOf, declareRegistry } from "../../test/catalog-fixture.js";
import { installAuthority, installConduit } from "../root.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM, WaypointCallSchema } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { cardCountKey, SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { BADGE_MARK, BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import { STALENESS_UNREAD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { stalenessBadge } from "../derivations/state-badge.js";

const NOTE = "Note";
const REACT = "Reactions-reactToNote";
const UNDO = "Reactions-undoReaction";
const ACTION = { react: "Reactions:react", undo: "Reactions:undo", ensure: "WayfareStepper:ensure" };
/** The outcomes of the waypoints a Note's tags call: a tag, whose concept its group's value fills, and the recall of the caller's tagging. */
const TAG = "tag {label} {id} as {concept}";
const RECALL = "recall tagging {id} at {at}";
/** A waypoint's call, as a link states it under the ensure step's outcome. */
const outcome = (waypoint: string, params: Record<string, string>) => ({ [WAYPOINT_OUTCOME_PARAM]: { waypoint, params } });

/** A Note's card with its likes, which the caller holds where `mine` names its like, and its emoji reactions by emoji. */
const modelOf = (mine: string | undefined): TCardModel => ({
	address: { persistedAs: NOTE, id: "n1" },
	access: recordAccess(Access.public, expectedAccess([Access.private, Access.public])),
	summary: [],
	threadParents: [],
	threadParentsTruncated: false,
	stale: { invalidation: null },
	links: {
		react: { method: REACT, params: { note: { id: "n1" } } },
		undo: { method: UNDO, params: {} },
		tag: { method: WAYPOINT_ENSURE_METHOD, params: outcome(TAG, { label: NOTE, id: "n1" }), waypointFills: { input: "concept" } },
		recallTag: { method: WAYPOINT_ENSURE_METHOD, params: outcome(RECALL, {}), waypointFills: { input: "id", pressedAt: "at" } },
	},
	counts: [
		{
			id: "likes",
			threads: false,
			label: "Likes",
			glyph: "♥",
			total: 2,
			saturated: false,
			mine: mine !== undefined,
			buckets: undefined,
			...(mine === undefined ? {} : { mineId: mine }),
			actLink: "react",
			actValue: "like",
			undoLink: "undo",
		},
		{
			id: "tags",
			threads: false,
			label: "Tags",
			total: 2,
			saturated: false,
			mine: true,
			buckets: [
				{ key: "urgent", count: 1, mineId: "tagging-3" },
				{ key: "later", count: 1 },
			],
			actLink: "tag",
			undoLink: "recallTag",
		},
	],
});

describe("a selected card's counts", () => {
	let followed: Array<{ method: string; params: Record<string, unknown> }>;
	let refusing: string | undefined;
	let may: (action: string) => boolean;

	beforeEach(() => {
		newPage();
		document.body.innerHTML = "";
		serveThePage();
		may = () => true;
		installAuthority({ ...authorityPort(), may: (action: string) => may(action) });
		followed = [];
		refusing = undefined;
		installConduit(
			new TestConduit((method, params) => {
				followed.push({ method, params });
				if (refusing !== undefined) throw new Error(refusing);
				return {};
			}),
		);
		const listed = stepsShown(
			[
				{
					method: REACT,
					stepperName: "Reactions",
					stepName: "reactToNote",
					pattern: "react to note {note} with {kind}",
					description: "Reacts.",
					capability: ACTION.react,
					paramDomains: { note: "note-ref", kind: "text" },
				},
				{
					method: UNDO,
					stepperName: "Reactions",
					stepName: "undoReaction",
					pattern: "undo reaction {reaction}",
					description: "Undoes.",
					capability: ACTION.undo,
					paramDomains: { reaction: "text" },
				},
				{
					method: WAYPOINT_ENSURE_METHOD,
					stepperName: "WayfareStepper",
					stepName: "ensure",
					pattern: "ensure {outcome}",
					description: "Ensures a waypoint.",
					capability: ACTION.ensure,
					paramDomains: { outcome: "statement" },
				},
			],
			{ "note-ref": { description: "A reference to a Note.", persistedAs: NOTE } },
			catalogOf({ types: [NOTE] }),
		);
		declareRegistry({ steps: listed.steps, domains: listed.domains, concerns: catalogOf({ types: [NOTE] }), predicates: [] });
	});
	afterEach(() => document.body.replaceChildren());

	async function mount(model: TCardModel, selected: boolean): Promise<ShuRecordCard> {
		const card = document.createElement("shu-record-card") as ShuRecordCard;
		card.model = model;
		card.selected = selected;
		document.body.appendChild(card);
		await card.updateComplete;
		return card;
	}
	/** The counts of a card, which its counts element shows. */
	const countsOf = (card: ShuRecordCard) => card.shadowRoot?.querySelector(SHU_TAG.RECORD_COUNTS)?.shadowRoot;

	it("marks a level its type permits where its scope holds more than one level, and not where the scope states one level", async () => {
		const card = await mount(modelOf(undefined), false);
		const mark = () => card.shadowRoot?.querySelector(SHU_TAG.ACCESS_LEVEL);
		expect(mark(), "the scope states the one level").toBeNull();
		card.mixedAccess = true;
		await card.updateComplete;
		expect(mark()).not.toBeNull();
	});
	it("names a reference in its scope after the relation that reaches it, so the reference doesn't read as the card's subject", async () => {
		const scope = { field: "context", relation: "Posted in", shown: { address: { persistedAs: NOTE, id: "roadmap" }, text: "Roadmap" } };
		const card = await mount({ ...modelOf(undefined), scope }, false);
		expect(card.shadowRoot?.querySelector(".scope")?.textContent?.replace(/\s+/g, " ").trim()).toBe("Posted in Roadmap");
	});
	const counted = (card: ShuRecordCard, target: string) => countsOf(card)?.querySelector<HTMLElement>(targetSelector(target));
	const likes = (card: ShuRecordCard) => counted(card, SHU_TARGETS["card-count"](cardCountKey("likes")));
	/** Waits for a press's call and the updates of the card and its counts. */
	const settled = async (card: ShuRecordCard) => {
		await new Promise((resolve) => setTimeout(resolve, 0));
		await card.updateComplete;
		await card.shadowRoot?.querySelector<ShuRecordCard>(SHU_TAG.RECORD_COUNTS)?.updateComplete;
	};

	it("states a thread's replies as a card states its counts, and their collapsed state without text arrow glyphs", async () => {
		const card = await mount(modelOf(undefined), false);
		const place = {
			visualDepth: 0,
			overflowDepth: 0,
			ancestorRails: [],
			hasChildren: true,
			descendantCount: 2,
			collapsed: false,
			offPageParents: [],
			crossParents: [],
			cycleParents: [],
		};
		card.place = place;
		await card.updateComplete;
		const branch = (): HTMLButtonElement | null | undefined => card.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["card-branch"]("n1")));
		expect(branch()?.textContent?.trim()).toBe(statedCount(REPLIES_TALLY_LABEL, 2));
		expect(branch()?.getAttribute("aria-expanded")).toBe("true");
		card.place = { ...place, collapsed: true };
		await card.updateComplete;
		expect(branch()?.textContent?.trim()).toBe(statedCount(REPLIES_TALLY_LABEL, 2));
		expect(branch()?.getAttribute("aria-expanded")).toBe("false");
	});

	it("adds the caller's like on a press, with the value the count sends, and states the call's success", async () => {
		const card = await mount(modelOf(undefined), true);
		const succeeded: Event[] = [];
		card.addEventListener(SHU_EVENT.STEP_SUCCESS, (e) => succeeded.push(e));
		likes(card)?.click();
		await settled(card);
		expect(followed).toEqual([{ method: REACT, params: { note: { id: "n1" }, kind: "like" } }]);
		expect(succeeded).toHaveLength(1);
	});

	it("shows why a press was refused, and doesn't state a success", async () => {
		refusing = "a reaction to the Note n1 is refused: this instance doesn't hold it";
		const card = await mount(modelOf(undefined), true);
		const succeeded: Event[] = [];
		card.addEventListener(SHU_EVENT.STEP_SUCCESS, (e) => succeeded.push(e));
		likes(card)?.click();
		await settled(card);
		expect(countsOf(card)?.querySelector(targetSelector(SHU_TARGETS["card-refusal"]))?.shadowRoot?.textContent).toContain(refusing);
		expect(succeeded).toHaveLength(0);
	});

	it("removes the caller's own like on a press, by the like's id", async () => {
		const card = await mount(modelOf("like-7"), true);
		expect(likes(card)?.getAttribute("aria-pressed")).toBe("true");
		likes(card)?.click();
		await settled(card);
		expect(followed).toEqual([{ method: UNDO, params: { reaction: "like-7" } }]);
	});

	it("tags the record with a group's concept through the waypoint's call, and recalls the caller's tagging at the time of the press", async () => {
		const card = await mount(modelOf(undefined), true);
		counted(card, SHU_TARGETS["card-count"](cardCountKey("tags", "later")))?.click();
		await settled(card);
		const pressed = new Date().toISOString();
		counted(card, SHU_TARGETS["card-count"](cardCountKey("tags", "urgent")))?.click();
		await settled(card);
		const [tagged, recalled] = followed;
		expect(tagged).toEqual({ method: WAYPOINT_ENSURE_METHOD, params: outcome(TAG, { label: NOTE, id: "n1", concept: "later" }) });
		expect(recalled?.params).toEqual(outcome(RECALL, { id: "tagging-3", at: expect.any(String) }));
		const { at } = WaypointCallSchema.parse(recalled?.params[WAYPOINT_OUTCOME_PARAM]).params;
		expect(String(at) >= pressed, "the recall states the time of its press").toBe(true);
	});

	it("shows a count as text on a card that isn't selected, and locked where the page doesn't hold the step's action", async () => {
		expect(countsOf(await mount(modelOf(undefined), false))?.querySelector(`button${targetSelector(SHU_TARGETS["card-count"](cardCountKey("likes")))}`)).toBeNull();
		document.body.replaceChildren();
		may = (action) => action !== ACTION.react;
		const locked = likes(await mount(modelOf(undefined), true));
		expect((locked as HTMLButtonElement | null | undefined)?.disabled).toBe(false);
		expect(locked?.textContent).toContain("🔒");
	});

	it("shows a grouped count at 0, whose groups are empty, as text beside the counts a press acts on", async () => {
		const none = modelOf(undefined);
		const ungrouped = none.counts.flatMap((count) => (count.buckets === undefined ? [{ ...count, total: 0 }] : []));
		const reactions = { id: "reactions", threads: false, label: "Reactions", total: 0, saturated: false, mine: false, buckets: undefined, actLink: "react" };
		const card = await mount({ ...none, counts: [...ungrouped, reactions] }, true);
		expect(likes(card)?.tagName, "the likes count stays a control").toBe("BUTTON");
		expect(counted(card, SHU_TARGETS["card-count"](cardCountKey("reactions")))?.tagName, "a count without a value its call takes").toBe("SPAN");
	});

	it("offers a count of 0 a reader adds to on a selected card, and doesn't show it on a card that isn't selected", async () => {
		const none = modelOf(undefined);
		const atZero: TCardModel = { ...none, counts: none.counts.flatMap((count) => (count.buckets === undefined ? [{ ...count, total: 0 }] : [])) };
		expect(likes(await mount(atZero, false)), "a card that isn't selected").toBeUndefined();
		document.body.replaceChildren();
		expect(likes(await mount(atZero, true))?.textContent?.trim()).toBe("♥ 0");
	});

	it("shows the unknown badge of a record a page read from its held copy, with why its staleness is unknown, and no badge of a current one", async () => {
		const held = await mount({ ...modelOf(undefined), stale: { unread: STALENESS_UNREAD.heldCopy } }, false);
		const badge = held.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-staleness"]("n1")));
		expect(badge?.textContent?.trim()).toBe(`${BADGE_MARK.unknown} ${BADGE_STATE.unknown}`);
		expect(badge?.getAttribute("aria-label")).toBe(`${BADGE_STATE.unknown}: ${stalenessBadge({ unread: STALENESS_UNREAD.heldCopy }, { persistedAs: NOTE, id: "n1" })?.sentence}`);
		document.body.replaceChildren();
		const current = await mount(modelOf(undefined), false);
		expect(current.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-staleness"]("n1")))).toBeNull();
	});
});
