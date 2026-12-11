// @vitest-environment jsdom
/** A chip previews what it names while the pointer is over it or its box holds the keyboard's focus, and ends the preview after. Every chip's
 *  whole body opens its panel in the group's one sub-row, which is headed by the chip's label and its counts. */
import { describe, expect, it, vi } from "vitest";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { CHIP_CARET, type TChip } from "./shu-chip-group.js";
import { CHIP_COUNT, CHIP_STATE, CHIP_STATES } from "../../domains/chip-states.js";
import "./shu-chip-group.js";

type TGroup = HTMLElement & {
	chips: TChip[];
	onToggle: (id: string, checked: boolean) => void;
	onPreview?: (id: string | null) => void;
	onOpen?: (id: string | null) => void;
	renderPanel?: (chip: TChip) => unknown;
	open: string | null;
	monochrome: boolean;
	countShows: string;
	updateComplete: Promise<unknown>;
};

const CHIPS: TChip[] = [
	{ id: "Email", label: "Email", checked: true, count: counted(523), drawn: 20, controls: { narrowedBy: [] } },
	{ id: "Person", label: "Person", checked: true, count: counted(7), drawn: 3, controls: { narrowedBy: [{ field: "folder", value: "Drafts" }] } },
	{ id: "Note", label: "Note", checked: true },
];

/** A group whose host holds the open chip as the filter does: a body press reports the chip, and the host sets it open. */
async function mount(chips: TChip[] = CHIPS, monochrome = false): Promise<{ el: TGroup; toggled: Array<[string, boolean]>; panels: TChip[] }> {
	document.body.innerHTML = "";
	const el = document.createElement(SHU_TAG.CHIP_GROUP) as TGroup;
	el.monochrome = monochrome;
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
	document.body.appendChild(el);
	await el.updateComplete;
	return { el, toggled, panels };
}

const chipOf = (el: TGroup, id: string): Element | null | undefined =>
	Array.from(el.shadowRoot?.querySelectorAll(".chip") ?? []).find((c) => c.querySelector("input")?.getAttribute("aria-label") === id);
const bodyOf = (el: TGroup, id: string): HTMLButtonElement | null | undefined => chipOf(el, id)?.querySelector<HTMLButtonElement>("button.body");
const panelOf = (el: TGroup): Element | null | undefined => el.shadowRoot?.querySelector(".panel");
const headingOf = (el: TGroup): string | undefined => panelOf(el)?.querySelector(".heading")?.textContent?.trim();
async function pressChip(el: TGroup, id: string): Promise<void> {
	bodyOf(el, id)?.click();
	await el.updateComplete;
}

describe("a chip's preview", () => {
	it("previews while the pointer is over the chip or its box holds the focus, and ends after either", async () => {
		const previewed = vi.fn();
		const { el } = await mount();
		el.onPreview = previewed;
		await el.updateComplete;
		const chip = chipOf(el, "Email");
		const box = chip?.querySelector("input");
		if (!chip || !box) throw new Error("the group doesn't render its chip");
		chip.dispatchEvent(new MouseEvent("mouseenter"));
		chip.dispatchEvent(new MouseEvent("mouseleave"));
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
		const caret = (id: string): string | null | undefined => chipOf(el, id)?.querySelector(".caret")?.textContent?.trim();
		const narrowed = (id: string): [string | null, string | null] | undefined => {
			const span = chipOf(el, id)?.querySelector(".narrowed");
			return span === null || span === undefined ? undefined : [span.textContent?.trim() ?? null, span.getAttribute("aria-description")];
		};
		expect([caret("Email"), caret("Person")], "both chips offer controls").toEqual([CHIP_CARET.closed, CHIP_CARET.closed]);
		expect([narrowed("Email"), narrowed("Person")], "only Person is narrowed").toEqual([undefined, [`${CHIP_STATES.narrowed.symbol}1`, "folder Drafts"]]);
		expect([chipOf(el, "Note")?.querySelector(".caret"), chipOf(el, "Note")?.querySelector(".narrowed")], "a chip whose panel states counts alone shows neither").toEqual([
			null,
			null,
		]);
		await pressChip(el, "Person");
		expect(caret("Person"), "the caret points at the open panel").toBe(CHIP_CARET.open);
	});
});

describe("the group's one sub-row", () => {
	it("holds one panel whichever chip is open, and none is drawn while no chip is open", async () => {
		const { el, panels } = await mount();
		expect([panelOf(el)?.hasAttribute("hidden"), panels.length], "the panel is there but holds nothing").toEqual([true, 0]);
		await pressChip(el, "Email");
		await pressChip(el, "Person");
		expect(el.shadowRoot?.querySelectorAll(".panel")).toHaveLength(1);
		expect(panelOf(el)?.hasAttribute("hidden"), "the open chip's panel shows").toBe(false);
		expect(
			panels.map((chip) => chip.id),
			"the panel is drawn for the open chip alone",
		).toEqual(["Email", "Person"]);
	});

	it("names the panel by the open chip's aria-controls and heads it by the chip's label and the records it draws of the records it holds", async () => {
		const { el } = await mount();
		expect(bodyOf(el, "Email")?.hasAttribute("aria-controls"), "a closed chip controls no panel").toBe(false);
		await pressChip(el, "Email");
		const panel = panelOf(el);
		expect(bodyOf(el, "Email")?.getAttribute("aria-controls"), "the open chip names the panel it opened").toBe(panel?.id);
		expect([panel?.getAttribute("data-chip-panel"), headingOf(el)]).toEqual(["Email", "Email: 20 of 523 drawn"]);
		await pressChip(el, "Note");
		expect(headingOf(el), "a chip that states no count is headed by its label").toBe("Note");
	});

	it("heads the panel with the concern a feature reads it by, keyed by its chip", async () => {
		const { el } = await mount();
		await pressChip(el, "Person");
		const heading = panelOf(el)?.querySelector(".heading");
		expect([heading?.getAttribute("data-concern"), heading?.getAttribute("data-concern-key")]).toEqual([SHU_CONCERNS["chip-group-panel"], "Person"]);
	});
});

describe("a host that names its group of chips in its own words", () => {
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
	// Each state reads by a mark and by its accessible state: drawn by the box's native checked state, selected by aria-current on the body,
	// opened by aria-expanded, and narrowed by the description of its count. A graph in monochrome draws no swatch, and every state still reads.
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
		{ id: "Agent", label: "Agent", checked: false, count: counted(7), drawn: 7, color: "#3a3" },
	];
	const statesOf = (el: TGroup, id: string): string[] => (chipOf(el, id)?.getAttribute("data-states") ?? "").split(" ");

	it.each([false, true])("reads drawn, hidden, selected, opened and narrowed through the accessible state, with monochrome %s", async (monochrome) => {
		const { el } = await mount(STATED, monochrome);
		const box = (id: string) => chipOf(el, id)?.querySelector("input");
		expect([box("Action")?.checked, box("Agent")?.checked], "drawn is the box's checked state").toEqual([true, false]);
		expect([bodyOf(el, "Action")?.getAttribute("aria-current"), bodyOf(el, "Agent")?.getAttribute("aria-current")], "selected").toEqual(["true", "false"]);
		await pressChip(el, "Action");
		expect([bodyOf(el, "Action")?.getAttribute("aria-expanded"), bodyOf(el, "Agent")?.getAttribute("aria-expanded")], "opened").toEqual(["true", "false"]);
		expect(chipOf(el, "Action")?.querySelector(".narrowed")?.getAttribute("aria-description"), "narrowed").toBe("actionStatus completed");
		expect(statesOf(el, "Action")).toEqual([CHIP_STATE.drawn, CHIP_STATE.selected, CHIP_STATE.opened, CHIP_STATE.narrowed]);
		expect(statesOf(el, "Agent")).toEqual([CHIP_STATE.hidden]);
	});

	it.each([false, true])("states each state in text and symbol, and fills a swatch only in colour, with monochrome %s", async (monochrome) => {
		const { el } = await mount(STATED, monochrome);
		const text = (id: string): string | undefined => bodyOf(el, id)?.textContent?.replace(/\s+/g, " ").trim();
		expect(text("Action"), "the selected mark, the drawn of the total and the narrowed mark").toBe(
			`${CHIP_STATES.selected.symbol}Action 20/523 ${CHIP_CARET.closed}${CHIP_STATES.narrowed.symbol}1`,
		);
		expect(text("Agent"), "a hidden chip draws none of its records").toBe("Agent 0/7");
		expect(chipOf(el, "Action")?.hasAttribute("data-swatch"), "a swatch fills the chip in colour only").toBe(!monochrome);
	});
});
