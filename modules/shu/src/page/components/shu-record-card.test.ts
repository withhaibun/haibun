// @vitest-environment jsdom
/**
 * A selected card's counts are controls: a press adds the caller's record of a count where the caller doesn't hold one, and removes
 * it where the caller does, each through the record's link with its one open input filled. A count whose step the page doesn't hold
 * the action of is shown locked.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "./shu-record-card.js";
import type { ShuRecordCard } from "./shu-record-card.js";
import type { TCardModel } from "../derivations/card-model.js";
import { stepsShown, serveThePage, newPage, TestConduit } from "../../test/setup.js";
import { authorityPort } from "../authority/controllers/page-authority-controller.js";
import { catalogOf, declareRegistry } from "../../test/catalog-fixture.js";
import { installAuthority, installConduit } from "../root.js";
import { SHU_EVENT } from "../../domains/elements.js";
import { cardCountTestId, SHU_TEST_IDS } from "../../domains/test-ids.js";

const NOTE = "Note";
const REACT = "Reactions-reactToNote";
const UNDO = "Reactions-undoReaction";
const ACTION = { react: "Reactions:react", undo: "Reactions:undo" };

/** A Note's card with its likes, which the caller holds where `mine` names its like, and its emoji reactions by emoji. */
const modelOf = (mine: string | undefined): TCardModel => ({
	address: { persistedAs: NOTE, id: "n1" },
	summary: [],
	threadParents: [],
	threadParentsTruncated: false,
	links: {},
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
			act: { link: { method: REACT, params: { note: { id: "n1" } } }, value: "like" },
			undo: { method: UNDO, params: {} },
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
	const likes = (card: ShuRecordCard) => card.shadowRoot?.querySelector<HTMLElement>(`[data-testid="${cardCountTestId("likes")}"]`);

	it("shows the thread branch state without text arrow glyphs", async () => {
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
		const branch = (): HTMLButtonElement | null | undefined => card.shadowRoot?.querySelector(`[data-testid="${SHU_TEST_IDS.CARD.BRANCH}-n1"]`);
		expect(branch()?.textContent?.trim()).toBe("2 replies");
		expect(branch()?.getAttribute("aria-expanded")).toBe("true");
		card.place = { ...place, collapsed: true };
		await card.updateComplete;
		expect(branch()?.textContent?.trim()).toBe("2 replies hidden");
		expect(branch()?.getAttribute("aria-expanded")).toBe("false");
	});

	it("adds the caller's like on a press, with the value the count sends, and states the call's success", async () => {
		const card = await mount(modelOf(undefined), true);
		const succeeded: Event[] = [];
		card.addEventListener(SHU_EVENT.STEP_SUCCESS, (e) => succeeded.push(e));
		likes(card)?.click();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(followed).toEqual([{ method: REACT, params: { note: { id: "n1" }, kind: "like" } }]);
		expect(succeeded).toHaveLength(1);
	});

	it("shows why a press was refused, and doesn't state a success", async () => {
		refusing = "a reaction to the Note n1 is refused: this instance doesn't hold it";
		const card = await mount(modelOf(undefined), true);
		const succeeded: Event[] = [];
		card.addEventListener(SHU_EVENT.STEP_SUCCESS, (e) => succeeded.push(e));
		likes(card)?.click();
		await new Promise((resolve) => setTimeout(resolve, 0));
		await card.updateComplete;
		expect(card.shadowRoot?.querySelector(`[data-testid="${SHU_TEST_IDS.CARD.REFUSAL}"]`)?.shadowRoot?.textContent).toContain(refusing);
		expect(succeeded).toHaveLength(0);
	});

	it("removes the caller's own like on a press, by the like's id", async () => {
		const card = await mount(modelOf("like-7"), true);
		expect(likes(card)?.getAttribute("aria-pressed")).toBe("true");
		likes(card)?.click();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(followed).toEqual([{ method: UNDO, params: { reaction: "like-7" } }]);
	});

	it("shows a count as text on a card that isn't selected, and locked where the page doesn't hold the step's action", async () => {
		expect((await mount(modelOf(undefined), false)).shadowRoot?.querySelector(`button[data-testid="${cardCountTestId("likes")}"]`)).toBeNull();
		document.body.replaceChildren();
		may = (action) => action !== ACTION.react;
		const locked = likes(await mount(modelOf(undefined), true));
		expect((locked as HTMLButtonElement | null | undefined)?.disabled).toBe(false);
		expect(locked?.textContent).toContain("🔒");
	});

	it("offers a count of 0 a reader adds to on a selected card, and doesn't show it on a card that isn't selected", async () => {
		const none = modelOf(undefined);
		const atZero: TCardModel = { ...none, counts: none.counts.map((count) => ({ ...count, total: 0 })) };
		expect(likes(await mount(atZero, false)), "a card that isn't selected").toBeNull();
		document.body.replaceChildren();
		expect(likes(await mount(atZero, true))?.textContent?.trim()).toBe("♥ 0");
	});
});
