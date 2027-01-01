// @vitest-environment jsdom
/**
 * A selected card's counts are controls: a press adds the caller's record of a count where the caller doesn't hold one, through the
 * record's link, which the card provides through RecordContext, with its one open input filled. Where the caller holds one, a press follows
 * the undo link that record's type declares: at once, or through its form where the link leaves an input open, as the reason of a recall. A
 * count whose step the page doesn't hold the action of is shown locked.
 */
import { beforeEach, describe, expect, it, afterEach } from "vitest";
import "./shu-record-card.js";
import type { ShuRecordCard } from "./shu-record-card.js";
import type { ShuRecordCounts } from "./shu-record-counts.js";
import { statedCount, type TCardModel } from "../derivations/card-model.js";
import { REPLIES_TALLY_LABEL } from "@haibun/core/lib/domains/hypermedia.js";
import { expectedAccess, recordAccess } from "../derivations/access.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { callFormIn, stateInline, stepsShown, type TReportedToRun, mounted, refusalsIn, nextTask, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { CLIENT_LOG_METHOD } from "../domains/page-calls.js";
import { catalogOf, declareRegistry } from "../../test/catalog-fixture.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { cardCountKey, pageConcern, SHU_TARGETS } from "../../domains/concern-targets.js";
import { REFUSED_SAID, stepCallReport } from "../controllers/step-call-controller.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { CALL_INVOKE } from "@haibun/core/lib/domains/index-view.js";
import { BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import { STALENESS_UNREAD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { correctionBadge, outcomeBadge, stalenessBadge } from "../derivations/state-badge.js";
import { EARL_LABEL, EARL_MODE, EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

const NOTE = "Note";
const LIKE = "Like";
const TAGGING = "Tagging";
const REACT = stepMethodName("Reactions", "reactToNote");
const UNDO = stepMethodName("Reactions", "undoReaction");
const ACTION = { react: "Reactions:react", undo: "Reactions:undo", ensure: "WayfareStepper:ensure" };
/** The outcomes of the waypoints that tag a Note, whose concept its group's value fills, and that recall a tagging, whose reason a reader states. */
const TAG = "tag {label} {id} as {concept}";
const RECALL = "{label} {id} is recalled because {reason}";
/** A Note, and the types it counts, each with the call by which its caller's own record is taken back. */
const CATALOG = catalogOf({
	types: [NOTE, LIKE, TAGGING],
	links: {
		[LIKE]: { undo: { method: UNDO, params: ["id"], summary: "Undo this like" } },
		[TAGGING]: { recall: { waypoint: RECALL, record: { label: "label", id: "id" }, invoke: CALL_INVOKE.inline, summary: "Recall this tagging, stating why" } },
	},
});
/** A waypoint's call, as a link states it under the ensure step's outcome. */
const outcome = (waypoint: string, params: Record<string, string>) => ({ [WAYPOINT_OUTCOME_PARAM]: { waypoint, params } });

/** A Note's card with its likes, which the caller holds where `mine` names its like, and its emoji reactions by emoji. */
const modelOf = (mine: string | undefined): TCardModel => ({
	address: { persistedAs: NOTE, id: "n1" },
	access: recordAccess(Access.unrestricted, expectedAccess([Access.confidential, Access.unrestricted])),
	summary: [],
	threadParents: [],
	threadParentsTruncated: false,
	stale: { invalidation: null },
	corrected: { correction: null },
	modelDerived: undefined,
	links: {
		react: { method: REACT, params: { note: { id: "n1" } } },
		tag: { method: WAYPOINT_ENSURE_METHOD, params: outcome(TAG, { label: NOTE, id: "n1" }), waypointFills: { input: "concept" } },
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
			from: LIKE,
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
			from: TAGGING,
			undoLink: "recall",
		},
	],
});

describe("a selected card's counts", () => {
	let followed: Array<{ method: string; params: Record<string, unknown> }>;
	/** The page's reports to actuality, which a call that ends refused states through the monitor's client-log step. */
	let reported: TReportedToRun[];
	let refusing: string | undefined;
	let may: (action: string) => boolean;

	let page: TShuTestHandle;
	afterEach(() => page.teardown());
	beforeEach(() => {
		may = () => true;
		followed = [];
		reported = [];
		refusing = undefined;
		page = setupShuTest({
			may: (action) => may(action),
			dispatch: (method, params) => {
				if (method === CLIENT_LOG_METHOD) {
					reported.push(params.event as TReportedToRun);
					return {};
				}
				followed.push({ method, params });
				if (refusing !== undefined) throw new Error(refusing);
				return {};
			},
		});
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
					pattern: "undo reaction {id}",
					description: "Undoes.",
					capability: ACTION.undo,
					paramDomains: { id: "text" },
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
			CATALOG,
		);
		declareRegistry({ steps: listed.steps, domains: listed.domains, concerns: CATALOG, predicates: [] });
	});

	function mount(model: TCardModel, selected: boolean): Promise<ShuRecordCard> {
		return mounted(document.createElement(SHU_TAG.RECORD_CARD) as ShuRecordCard, { model, selected });
	}
	/** The element that shows a card's counts, which a card that shows none of them leaves out. */
	const shownCounts = (card: ShuRecordCard) => card.shadowRoot?.querySelector<ShuRecordCounts>(SHU_TAG.RECORD_COUNTS);
	const countsView = (card: ShuRecordCard): ShuRecordCounts => {
		const counts = shownCounts(card);
		if (counts === null || counts === undefined) throw new Error("the card doesn't show its counts");
		return counts;
	};
	const countsOf = (card: ShuRecordCard) => shownCounts(card)?.shadowRoot;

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
		expect(card.shadowRoot?.querySelector(".scope")?.textContent.replace(/\s+/g, " ").trim()).toBe("Posted in Roadmap");
	});
	const counted = (card: ShuRecordCard, target: string) => countsOf(card)?.querySelector<HTMLElement>(targetSelector(target));
	const tag = (card: ShuRecordCard, concept: string) => counted(card, SHU_TARGETS["card-count"](cardCountKey("tags", concept)));
	const likes = (card: ShuRecordCard) => counted(card, SHU_TARGETS["card-count"](cardCountKey("likes")));
	/** Waits for a press's call and the updates of the card and its counts. */
	const settled = async (card: ShuRecordCard) => {
		await nextTask();
		await card.updateComplete;
		await countsView(card).updateComplete;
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
		expect(branch()?.textContent.trim()).toBe(statedCount(REPLIES_TALLY_LABEL, 2));
		expect(branch()?.getAttribute("aria-expanded")).toBe("true");
		card.place = { ...place, collapsed: true };
		await card.updateComplete;
		expect(branch()?.textContent.trim()).toBe(statedCount(REPLIES_TALLY_LABEL, 2));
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
		expect(refusalsIn(countsView(card))).toMatchObject([{ error: expect.stringContaining(refusing) }]);
		expect(succeeded).toHaveLength(0);
		expect(reported, "the refused call states its concern, its step, and its cause to actuality").toEqual([
			{ level: "warn", source: "step-call", message: stepCallReport(pageConcern("card-count", cardCountKey("likes")), REACT, REFUSED_SAID, refusing) },
		]);
	});

	it("removes the caller's own like on a press, through the call that like offers", async () => {
		const card = await mount(modelOf("like-7"), true);
		expect(likes(card)?.getAttribute("aria-pressed")).toBe("true");
		likes(card)?.click();
		await settled(card);
		expect(followed).toEqual([{ method: UNDO, params: { id: "like-7" } }]);
	});

	it("tags the record with a group's concept through the waypoint's call", async () => {
		const card = await mount(modelOf(undefined), true);
		tag(card, "later")?.click();
		await settled(card);
		expect(followed).toEqual([{ method: WAYPOINT_ENSURE_METHOD, params: outcome(TAG, { label: NOTE, id: "n1", concept: "later" }) }]);
	});

	it("opens the recall the caller's own tagging offers, and recalls the tagging with the reason a reader states", async () => {
		const card = await mount(modelOf(undefined), true);
		tag(card, "urgent")?.click();
		await settled(card);
		expect(followed, "a press calls nothing before a reader states the reason").toEqual([]);
		expect(tag(card, "urgent")?.getAttribute("aria-expanded")).toBe("true");
		await stateInline(countsView(card), "it names another note");
		await settled(card);
		expect(followed).toEqual([{ method: WAYPOINT_ENSURE_METHOD, params: outcome(RECALL, { label: TAGGING, id: "tagging-3", reason: "it names another note" }) }]);
		expect(callFormIn(countsView(card)), "a recall that returned closes its form").toBeNull();
	});

	it("closes the recall's form where a reader presses the tag again, and where the card isn't selected any more", async () => {
		const card = await mount(modelOf(undefined), true);
		tag(card, "urgent")?.click();
		await settled(card);
		tag(card, "urgent")?.click();
		await settled(card);
		expect(callFormIn(countsView(card))).toBeNull();
		expect(tag(card, "urgent")?.getAttribute("aria-expanded")).toBe("false");
		tag(card, "urgent")?.click();
		await settled(card);
		card.selected = false;
		await settled(card);
		expect(callFormIn(countsView(card))).toBeNull();
		expect(followed).toEqual([]);
	});

	it("shows a count as text on a card that isn't selected, and locked where the page doesn't hold the step's action", async () => {
		expect(countsOf(await mount(modelOf(undefined), false))?.querySelector(`button${targetSelector(SHU_TARGETS["card-count"](cardCountKey("likes")))}`)).toBeNull();
		document.body.replaceChildren();
		may = (action) => action !== ACTION.react;
		const locked = likes(await mount(modelOf(undefined), true));
		expect((locked as HTMLButtonElement | null | undefined)?.disabled).toBe(false);
		expect(locked?.textContent).toContain(SYMBOLS.locked.glyph);
	});

	it("shows a grouped count at 0, whose groups are empty, as text beside the counts a press acts on", async () => {
		const none = modelOf(undefined);
		const ungrouped = none.counts.flatMap((count) => (count.buckets === undefined ? [{ ...count, total: 0 }] : []));
		const reactions = { id: "reactions", threads: false, label: "Reactions", total: 0, saturated: false, mine: false, buckets: undefined, actLink: "react", from: LIKE };
		const card = await mount({ ...none, counts: [...ungrouped, reactions] }, true);
		expect(likes(card)?.tagName, "the likes count stays a control").toBe("BUTTON");
		expect(counted(card, SHU_TARGETS["card-count"](cardCountKey("reactions")))?.tagName, "a count without a value its call takes").toBe("SPAN");
	});

	it("offers a count of 0 a reader adds to on a selected card, and doesn't show it on a card that isn't selected", async () => {
		const none = modelOf(undefined);
		const atZero: TCardModel = { ...none, counts: none.counts.flatMap((count) => (count.buckets === undefined ? [{ ...count, total: 0 }] : [])) };
		expect(likes(await mount(atZero, false)), "a card that isn't selected").toBeUndefined();
		document.body.replaceChildren();
		expect(likes(await mount(atZero, true))?.textContent.trim()).toBe("♥ 0");
	});

	it("shows the badge of a record a model took part in, which names the model, and none where the read states no model", async () => {
		const modelDerived = { verdict: VERDICT.proved, influences: [{ id: "influence-1", agent: "example:thinker" }] };
		const shown = await mount({ ...modelOf(undefined), modelDerived }, false);
		const badge = shown.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-model-derived"]("n1")));
		expect(badge?.getAttribute("aria-label")).toBe(`${BADGE_STATE.modelDerived}: example:thinker took part in what it states`);
		document.body.replaceChildren();
		const plain = await mount(modelOf(undefined), false);
		expect(plain.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-model-derived"]("n1")))).toBeNull();
	});

	it("shows the refuted badge of a record whose claim a person corrected, and none where no correction holds or its read didn't read one", async () => {
		const correction = {
			assertion: "a-1",
			assertedBy: "did:key:reader",
			mode: EARL_MODE.manual,
			outcome: EARL_OUTCOME.failed,
			info: "it names another note",
			generatedAtTime: "2026-12-07T00:00:00.000Z",
			accessLevel: Access.confidential,
		};
		const corrected = await mount({ ...modelOf(undefined), corrected: { correction } }, false);
		const badge = corrected.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-correction"]("n1")));
		expect(badge?.textContent).toContain(BADGE_STATE.refuted);
		expect(badge?.getAttribute("aria-label")).toBe(`${BADGE_STATE.refuted}: ${correctionBadge({ correction })?.sentence}`);
		document.body.replaceChildren();
		const standing = await mount(modelOf(undefined), false);
		expect(standing.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-correction"]("n1")))).toBeNull();
		document.body.replaceChildren();
		const held = await mount({ ...modelOf(undefined), corrected: { unread: STALENESS_UNREAD.heldCopy } }, false);
		expect(held.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-correction"]("n1")))).toBeNull();
	});

	it("shows the verdict of the outcome its record states as a badge that opens the result, and no badge where it states none", async () => {
		const statedBy = { persistedAs: EARL_LABEL.testResult, id: "r1" };
		const failed = await mount({ ...modelOf(undefined), outcome: { outcome: EARL_OUTCOME.failed, statedBy } }, false);
		const badge = failed.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["card-outcome"]));
		expect(badge?.getAttribute("data-state")).toBe(BADGE_STATE.refuted);
		expect(badge?.getAttribute("aria-label")).toBe(`${BADGE_STATE.refuted}: ${outcomeBadge(EARL_OUTCOME.failed, statedBy).sentence}`);
		document.body.replaceChildren();
		const plain = await mount(modelOf(undefined), false);
		expect(plain.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["card-outcome"]))).toBeNull();
	});

	it("shows the unknown badge of a record a page read from its held copy, with why its staleness is unknown, and no badge of a current one", async () => {
		const held = await mount({ ...modelOf(undefined), stale: { unread: STALENESS_UNREAD.heldCopy } }, false);
		const badge = held.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-staleness"]("n1")));
		expect(badge?.textContent.trim()).toBe(`${SYMBOLS.unknown.glyph} ${BADGE_STATE.unknown}`);
		expect(badge?.getAttribute("aria-label")).toBe(`${BADGE_STATE.unknown}: ${stalenessBadge({ unread: STALENESS_UNREAD.heldCopy }, { persistedAs: NOTE, id: "n1" })?.sentence}`);
		document.body.replaceChildren();
		const current = await mount(modelOf(undefined), false);
		expect(current.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-staleness"]("n1")))).toBeNull();
	});
});
