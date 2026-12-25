// @vitest-environment jsdom
/** A chip previews what it names while the pointer is over it or its box holds the keyboard's focus, and ends the preview after. Every chip's
 *  whole body opens its panel, which the chip heads as its folder tab. */
import { mounted } from "../../test/setup.js";
import { describe, expect, it, vi } from "vitest";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { type TChip } from "./shu-chip-group.js";
import { CHIP_COUNT, CHIP_COUNT_HEAD, CHIP_STATE, CHIP_STATES } from "../../domains/chip-states.js";
import { FOLDER_TAB } from "./folder-tab-styles.js";
import "./shu-chip-group.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

type TGroup = HTMLElement & {
	chips: TChip[];
	onToggle: (id: string, checked: boolean) => void;
	onPreview?: (id: string | null) => void;
	onOpen?: (id: string | null) => void;
	renderPanel?: (chip: TChip) => unknown;
	open: string | null;
	countShows: string;
	name: string | undefined;
	updateComplete: Promise<unknown>;
};

const CHIPS: TChip[] = [
	{ id: "Email", label: "Email", checked: true, count: counted(523), drawn: 20, controls: { narrowedBy: [] } },
	{ id: "Person", label: "Person", checked: true, count: counted(7), drawn: 3, controls: { narrowedBy: [{ field: "folder", value: "Drafts" }] } },
	{ id: "Note", label: "Note", checked: true },
];

/** A group whose host holds the open chip as the filter does: a body press reports the chip, and the host sets it open. */
async function mount(chips: TChip[] = CHIPS): Promise<{ el: TGroup; toggled: Array<[string, boolean]>; panels: TChip[] }> {
	const el = document.createElement(SHU_TAG.CHIP_GROUP) as TGroup;
	el.countShows = CHIP_COUNT.drawnOfTotal;
	const toggled: Array<[string, boolean]> = [];
	const panels: TChip[] = [];
	el.chips = chips;
	el.onToggle = (id, checked) => toggled.push([id, checked]);
	el.onOpen = (id) => {
		el.open = id;
	};
	el.renderPanel = (chip) => {
		panels.push(chip);
		return "";
	};
	await mounted(el);
	return { el, toggled, panels };
}

const chipOf = (el: TGroup, id: string): Element | null | undefined =>
	Array.from(el.shadowRoot?.querySelectorAll(".chip") ?? []).find((c) => c.querySelector("input")?.getAttribute("aria-label") === id);
const bodyOf = (el: TGroup, id: string): HTMLButtonElement | null | undefined =>
	chipOf(el, id)?.querySelector<HTMLButtonElement>(concernSelector({ concern: SHU_CONCERNS["chip-group-body"] }));
const panelOf = (el: TGroup): Element | null | undefined => el.shadowRoot?.querySelector(`.${FOLDER_TAB.body}`);
async function pressChip(el: TGroup, id: string): Promise<void> {
	bodyOf(el, id)?.click();
	await el.updateComplete;
}

describe("a chip's preview", () => {
	it("states a row's description on its name as the browser's own hover text", async () => {
		const el = await mounted(
			document.createElement(SHU_TAG.CHIP_GROUP) as HTMLElement & { name: string; description: string; chips: unknown[]; updateComplete: Promise<boolean> },
			{ name: "search", description: "Find records by their words.", chips: [] },
		);
		expect(el.shadowRoot?.querySelector(".name")?.getAttribute("title")).toBe("Find records by their words.");
		el.remove();
	});

	it("previews while the pointer is over the chip or its box holds the focus, and ends after either", async () => {
		const previewed = vi.fn();
		const { el } = await mount();
		el.onPreview = previewed;
		await el.updateComplete;
		const chip = chipOf(el, "Email");
		const box = chip?.querySelector("input");
		if (!chip || !box) throw new Error("the group doesn't render its chip");
		chip.dispatchEvent(new PointerEvent("pointermove"));
		chip.dispatchEvent(new PointerEvent("pointerleave"));
		box.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		box.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
		expect(previewed.mock.calls).toEqual([["Email"], [null], ["Email"], [null]]);
	});
});

describe("a chip's two controls", () => {
	it("toggles the chip when its box is pressed, without opening it", async () => {
		const { el, toggled } = await mount();
		chipOf(el, "Email")?.querySelector("input")?.click();
		await el.updateComplete;
		expect(toggled).toEqual([["Email", false]]);
		expect(el.open).toBeNull();
	});

	it("opens the chip's panel when its body is pressed and closes it when the body is pressed again, one chip's at a time, without toggling the chip", async () => {
		const { el, toggled } = await mount();
		await pressChip(el, "Email");
		expect(el.open).toBe("Email");
		expect(bodyOf(el, "Email")?.getAttribute("aria-expanded")).toBe("true");
		await pressChip(el, "Person");
		expect([el.open, bodyOf(el, "Email")?.getAttribute("aria-expanded")], "opening another chip closes the first").toEqual(["Person", "false"]);
		await pressChip(el, "Person");
		expect(el.open).toBeNull();
		expect(toggled, "pressing a body doesn't toggle").toEqual([]);
	});

	it("shows a caret only on a chip whose panel holds controls, and states the number of the fields that narrow it, each field and its value as its description", async () => {
		const { el } = await mount();
		const caret = (id: string): string | null | undefined => chipOf(el, id)?.querySelector(".caret")?.textContent.trim();
		const narrowed = (id: string): [string | null, string | null] | undefined => {
			const span = chipOf(el, id)?.querySelector(".narrowed");
			return span === null || span === undefined ? undefined : [span.textContent.trim(), span.getAttribute("aria-description")];
		};
		expect([caret("Email"), caret("Person")], "both chips offer controls").toEqual([SHU_SYMBOLS.collapsed.glyph, SHU_SYMBOLS.collapsed.glyph]);
		expect([narrowed("Email"), narrowed("Person")], "only Person is narrowed").toEqual([undefined, [`${CHIP_STATES.narrowed.symbol}1`, "folder Drafts"]]);
		expect([chipOf(el, "Note")?.querySelector(".caret"), chipOf(el, "Note")?.querySelector(".narrowed")], "a chip whose panel states counts alone shows neither").toEqual([
			null,
			null,
		]);
		await pressChip(el, "Person");
		expect(caret("Person"), "the caret points at the open panel").toBe(SHU_SYMBOLS.expanded.glyph);
	});
});

describe("the open chip's panel", () => {
	it("draws one panel, for the open chip alone, and none while no chip is open", async () => {
		const { el, panels } = await mount();
		expect([panelOf(el), panels.length], "no chip is open").toEqual([null, 0]);
		await pressChip(el, "Email");
		await pressChip(el, "Person");
		expect(el.shadowRoot?.querySelectorAll(`.${FOLDER_TAB.body}`)).toHaveLength(1);
		expect([...new Set(panels.map((chip) => chip.id))], "the panel follows its tab's line once it is placed, so it is drawn again then").toEqual(["Email", "Person"]);
	});

	it("draws the open chip as the tab of its panel, which its aria-controls names, and the panel as a band under the row rather than among its chips", async () => {
		const { el } = await mount();
		expect(bodyOf(el, "Email")?.hasAttribute("aria-controls"), "a closed chip controls no panel").toBe(false);
		await pressChip(el, "Email");
		const panel = panelOf(el);
		const row = el.shadowRoot?.querySelector(".content");
		expect(bodyOf(el, "Email")?.getAttribute("aria-controls"), "the open chip names the panel it opened").toBe(panel?.id);
		expect([chipOf(el, "Email")?.classList.contains(FOLDER_TAB.tab), chipOf(el, "Person")?.classList.contains(FOLDER_TAB.tab)]).toEqual([true, false]);
		expect([panel?.getAttribute("data-chip-panel"), panel?.getAttribute("aria-label")], "the panel is named by its chip").toEqual(["Email", "Email"]);
		expect([chipOf(el, "Person")?.parentElement === row, panel?.parentElement === row], "the chips stand in the row; the panel is the row's own band below them").toEqual([
			true,
			false,
		]);
	});

	it("carries the concern a feature reads a chip's count by, keyed by its chip, and names the count once in the row's name column", async () => {
		const { el } = await mount();
		el.name = "classes";
		await el.updateComplete;
		const count = chipOf(el, "Person")?.querySelector(".count");
		expect([count?.getAttribute("data-concern"), count?.getAttribute("data-concern-key"), count?.textContent]).toEqual([SHU_CONCERNS["chip-group-count"], "Person", "3/7"]);
		expect(el.shadowRoot?.querySelector(".name")?.textContent.trim()).toBe(`classes \u00B7 ${CHIP_COUNT_HEAD[CHIP_COUNT.drawnOfTotal]}`);
	});
});

describe("a host that names its group of chips in its own words", () => {
	it("carries the concern a feature presses a chip's body by, keyed by the name of what it shows, whatever states its own name holds", async () => {
		const { el } = await mount(CHIPS.slice(0, 1).map((chip) => ({ ...chip, selected: true })));
		const body = el.shadowRoot?.querySelector(`[data-concern="${SHU_CONCERNS["chip-group-body"]}"][data-concern-key="Email"]`);
		expect([body === bodyOf(el, "Email"), body?.textContent.includes(CHIP_STATES[CHIP_STATE.selected].word ?? "")]).toEqual([true, true]);
		expect(body?.getAttribute("aria-expanded")).toBe("false");
	});

	it("carries the page target the host keeps for a chip on the box a reader presses, and states no group name of its own", async () => {
		const { el } = await mount([
			{ id: "instrumentation", label: "Instrumentation", checked: false, count: counted(2), concern: { concern: SHU_CONCERNS["index-type-group"], key: "instrumentation" } },
		]);
		const box = el.shadowRoot?.querySelector("input");
		expect([box?.getAttribute("data-concern"), box?.getAttribute("data-concern-key")]).toEqual([SHU_CONCERNS["index-type-group"], "instrumentation"]);
		expect(el.shadowRoot?.querySelector(".name"), "the host labels the chips itself, so the group states no name").toBeNull();
	});
});

describe("a chip's states, each read without colour", () => {
	// Each state reads by a mark and by its accessible state: shown by the box's native checked state, selected by aria-current on the body,
	// opened by aria-expanded, and narrowed by the description of its count. A chip keeps its type's swatch, and every state reads without it.
	const STATED: TChip[] = [
		{
			id: "Action",
			label: "Action",
			checked: true,
			selected: true,
			count: counted(523),
			drawn: 20,
			color: "#a33",
			controls: { narrowedBy: [{ field: "actionStatus", value: "completed" }] },
		},
		{ id: "Agent", label: "Agent", checked: false, count: counted(7), drawn: 7, color: "#3a3", description: "A person or a program that acts." },
	];
	const statesOf = (el: TGroup, id: string): string[] => (chipOf(el, id)?.getAttribute("data-states") ?? "").split(" ");

	it("reads shown, hidden, selected, opened and narrowed through the accessible state", async () => {
		const { el } = await mount(STATED);
		const box = (id: string) => chipOf(el, id)?.querySelector("input");
		expect([box("Action")?.checked, box("Agent")?.checked], "shown is the box's checked state").toEqual([true, false]);
		expect([bodyOf(el, "Action")?.getAttribute("aria-current"), bodyOf(el, "Agent")?.getAttribute("aria-current")], "selected").toEqual(["true", "false"]);
		await pressChip(el, "Action");
		expect(
			[bodyOf(el, "Action")?.getAttribute("aria-expanded"), bodyOf(el, "Agent")?.getAttribute("aria-expanded")],
			"opened: a chip that opens nothing states no expanded state",
		).toEqual(["true", null]);
		expect(chipOf(el, "Action")?.querySelector(".narrowed")?.getAttribute("aria-description"), "narrowed").toBe("actionStatus completed");
		expect(statesOf(el, "Action")).toEqual([CHIP_STATE.drawn, CHIP_STATE.selected, CHIP_STATE.opened, CHIP_STATE.narrowed]);
		expect(statesOf(el, "Agent")).toEqual([CHIP_STATE.hidden]);
	});

	it("states each state in words the chip's own text carries, so a reader reads them as the chip's name", async () => {
		const { el } = await mount(STATED);
		const text = (id: string): string | undefined => bodyOf(el, id)?.textContent.replace(/\s+/g, " ").trim();
		expect(bodyOf(el, "Action")?.hasAttribute("aria-label"), "a chip's text is its name, so its words are read rather than replaced by the type's").toBe(false);
		expect(text("Agent"), "a hidden chip states no word: its box is clear and its label struck through").toBe("Agent 0/7");
		await pressChip(el, "Action");
		expect(text("Action"), "a selected chip states that it is current, and opening it adds that it is open").toBe(
			`${CHIP_STATES.selected.symbol}Action 20/523 \u00B7 ${CHIP_STATES.selected.word} \u00B7 ${CHIP_STATES.opened.word} ${SHU_SYMBOLS.expanded.glyph}${CHIP_STATES.narrowed.symbol}1`,
		);
	});

	it("keeps its marks in the name a reader reads, and opens no band for a chip that has no controls", async () => {
		const { el } = await mount(STATED);
		const mark = chipOf(el, "Action")?.querySelector(".mark");
		expect([mark?.textContent, mark?.hasAttribute("aria-hidden")], "the selected mark is read, not hidden from a reader").toEqual([CHIP_STATES.selected.symbol, false]);
		await pressChip(el, "Agent");
		expect([bodyOf(el, "Agent")?.hasAttribute("aria-expanded"), panelOf(el) ?? null], "a chip that opens nothing states nothing and draws no band").toEqual([false, null]);
	});

	it("states the type's name and a bare count, keeps its swatch, and shows its description on hover and focus", async () => {
		const { el } = await mount(STATED);
		const text = (id: string): string | undefined => bodyOf(el, id)?.textContent.replace(/\s+/g, " ").trim();
		expect(text("Action"), "the selected mark, the shown of the total, the word of its state, the narrowed mark").toBe(
			`${CHIP_STATES.selected.symbol}Action 20/523 \u00B7 ${CHIP_STATES.selected.word} ${SHU_SYMBOLS.collapsed.glyph}${CHIP_STATES.narrowed.symbol}1`,
		);
		expect(text("Agent"), "a hidden chip shows none of its records and states no word").toBe("Agent 0/7");
		expect([chipOf(el, "Action")?.hasAttribute("data-swatch"), chipOf(el, "Agent")?.hasAttribute("data-swatch")]).toEqual([true, true]);
		expect(chipOf(el, "Agent")?.getAttribute("title"), "the description is the browser's own hover text").toBe("A person or a program that acts.");
	});
});
