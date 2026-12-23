// @vitest-environment jsdom
/**
 * Behaviour contract for shu-column-strip minimize handling:
 *   - a minimized column never stays active: activation shifts to the nearest expanded column to its
 *     right, falling back to the left when an expanded column doesn't remain on the right
 *   - minimize persists via the pane's own persistFields, so a re-added pane with the same column key
 *     restores minimized, without stealing activation
 *   - the strip's width is always fully used: the pane that grows into the leftover is the rightmost one that CAN
 *     grow, which is not the rightmost pane when that one is collapsed
 */
import { describe, it, expect, beforeEach, beforeAll, vi } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { ShuColumnPane } from "./shu-column-pane.js";
import { ShuColumnStrip } from "./shu-column-strip.js";
import { SHU_EVENT, SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { activePane, stripPanes } from "../controllers/page-cell-controller.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import { clearStoredFields, storeFields } from "../../test/setup.js";
import { pageObservers, pagePaneStrip, pagePreferences } from "../root.js";
import { PANE_MARKS } from "../controllers/pane-controller.js";
import { html, type TemplateResult } from "lit";
import { EmptyStateSchema, ShuElement, type TLinkedData } from "./shu-element.js";

beforeAll(() => {
	provideLayout(); // a pane observes its own size for the footprint it reserves when docked
});

function makePane(label: string): ShuColumnPane {
	const pane = new ShuColumnPane();
	pane.setAttribute("label", label);
	pane.setAttribute("column-type", "entity");
	pane.dataset.columnKey = label;
	return pane;
}

/** A pane's title, its keyboard stop. */
const titleOf = (pane: ShuColumnPane): HTMLButtonElement => {
	const title = pane.titleControl;
	if (title === null) throw new Error(`pane ${pane.dataset.columnKey} doesn't render a title`);
	return title;
};

/** A horizontal arrow's keydown, composed as the keyboard's is, so it leaves the title's shadow root. */
const arrow = (key: string, modifiers: KeyboardEventInit = {}): KeyboardEvent =>
	new KeyboardEvent("keydown", { key, ...modifiers, bubbles: true, composed: true, cancelable: true });

function minimize(pane: ShuColumnPane): void {
	pane.setMinimized(true);
	pane.dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_MINIMIZE, { detail: { minimized: true }, bubbles: true, composed: true }));
}

/** A view that shows two records as links, each a column item. */
class ItemsView extends ShuElement<typeof EmptyStateSchema> {
	constructor() {
		super(EmptyStateSchema);
	}
	summarizeForContext(): TLinkedData | null {
		return null;
	}
	override items(): readonly HTMLElement[] {
		return [...(this.shadowRoot?.querySelectorAll<HTMLElement>("a") ?? [])];
	}
	render(): TemplateResult {
		return html`<a href="#one" tabindex="-1">one</a><a href="#two" tabindex="-1">two</a>`;
	}
}
customElements.define("test-items-view", ItemsView);

describe("shu-column-strip minimize", () => {
	let strip: ShuColumnStrip;
	let panes: ShuColumnPane[];

	beforeEach(async () => {
		clearStoredFields(SHU_TAG.COLUMN_PANE);
		activePane.set(null);
		document.body.innerHTML = "";
		strip = new ShuColumnStrip();
		document.body.appendChild(strip);
		await (strip as unknown as { updateComplete: Promise<unknown> }).updateComplete;
		panes = [makePane("A"), makePane("B"), makePane("C")];
		for (const p of panes) strip.addPane(p as ShuColumnPane & HTMLElement);
	});

	it("shifts activation to the next column on the right when the active column minimizes", () => {
		strip.activatePane(1);
		minimize(itemAt(panes, 1));
		expect(activePane.get()).toBe("C"); // the columnKey of panes[2]
	});

	it("falls back to the left when the minimized active column is rightmost", () => {
		strip.activatePane(2);
		minimize(itemAt(panes, 2));
		expect(activePane.get()).toBe("B"); // the columnKey of panes[1]
	});

	it("expand clears the persisted minimize so the column reopens expanded", () => {
		minimize(itemAt(panes, 1));
		itemAt(panes, 1).dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_EXPAND, { bubbles: true, composed: true }));
		pagePreferences().flush();
		const again = makePane("B");
		strip.addPane(again as ShuColumnPane & HTMLElement);
		expect(again.hasAttribute(SHU_ATTR.DATA_MINIMIZED)).toBe(false);
	});

	it("restores a remembered-minimized pane as minimized without giving it activation", () => {
		storeFields(SHU_TAG.COLUMN_PANE, "D", { minimized: true });
		const before = (strip as unknown as { state: { activeIndex: number } }).state.activeIndex;
		const d = makePane("D");
		strip.addPane(d as ShuColumnPane & HTMLElement);
		expect(d.hasAttribute(SHU_ATTR.DATA_MINIMIZED)).toBe(true);
		expect(d.hasAttribute(SHU_ATTR.COLLAPSED)).toBe(true);
		expect((strip as unknown as { state: { activeIndex: number } }).state.activeIndex).toBe(before);
	});
});

/**
 * The invariant the harvest depends on: while panes are open, one of them is active.
 *
 * removePane already repairs activation when the active pane goes away. The strip didn't repair it when a pane arrived while
 * the signal didn't name a pane, so a strip could hold panes with `activePane` null, which is what made the Ask pane
 * report that a pane wasn't selected while a column was plainly on screen.
 */
describe("shu-column-strip activation invariant", () => {
	let strip: ShuColumnStrip;

	beforeEach(async () => {
		clearStoredFields(SHU_TAG.COLUMN_PANE);
		activePane.set(null);
		document.body.innerHTML = "";
		strip = new ShuColumnStrip();
		document.body.appendChild(strip);
		await (strip as unknown as { updateComplete: Promise<unknown> }).updateComplete;
	});

	it("activates the first pane added when a pane isn't active", () => {
		strip.addPane(makePane("A") as ShuColumnPane & HTMLElement);
		expect(activePane.get()).toBe("A");
	});

	it("states its active pane's key, and the active pane alone states that it is current", async () => {
		const [a, b] = [makePane("A"), makePane("B")];
		strip.addPane(a as ShuColumnPane & HTMLElement);
		strip.addPane(b as ShuColumnPane & HTMLElement);
		activePane.set("B");
		await Promise.all([a.updateComplete, b.updateComplete]);
		expect(strip.getAttribute(SHU_ATTR.ACTIVE_PANE)).toBe("B");
		expect([a, b].map((pane) => pane.getAttribute(SHU_ATTR.ARIA_CURRENT))).toEqual(["false", "true"]);
	});

	it("leaves an existing activation alone when another pane is added", () => {
		strip.addPane(makePane("A") as ShuColumnPane & HTMLElement);
		strip.addPane(makePane("B") as ShuColumnPane & HTMLElement);
		expect(activePane.get()).toBe("A");
	});

	it("moves focus and activation between expanded columns with unmodified horizontal arrows, without wrapping", async () => {
		const panes = [makePane("A"), makePane("B")];
		for (const pane of panes) strip.addPane(pane);
		await Promise.all(panes.map((pane) => pane.updateComplete));
		const [a, b] = [itemAt(panes, 0), itemAt(panes, 1)];
		titleOf(a).focus();
		const moves = [
			[a, "ArrowRight", b],
			[b, "ArrowLeft", a],
		] as const;
		for (const [source, key, target] of moves) {
			const event = arrow(key);
			titleOf(source).dispatchEvent(event);
			expect(event.defaultPrevented).toBe(true);
			expect(target.shadowRoot?.activeElement).toBe(titleOf(target));
			expect(activePane.get()).toBe(target.dataset.columnKey);
		}
		const boundary = arrow("ArrowLeft");
		titleOf(a).dispatchEvent(boundary);
		expect(boundary.defaultPrevented).toBe(false);
		expect(a.shadowRoot?.activeElement).toBe(titleOf(a));
	});

	it("moves into a column's items from its title, among them by Up, Down, Home and End, back to the title from the first, and closes the newest column by Escape", async () => {
		const a = makePane("A");
		const view = new ItemsView();
		a.appendChild(view);
		strip.addPane(a);
		await Promise.all([a.updateComplete, view.updateComplete]);
		const [one, two] = view.items();
		if (one === undefined || two === undefined) throw new Error("the view shows two items");
		const focused = (): Element | null | undefined => view.shadowRoot?.activeElement;
		const settled = () => new Promise((resolve) => setTimeout(resolve));
		titleOf(a).dispatchEvent(arrow("ArrowDown"));
		expect(focused()).toBe(one);
		expect([one.tabIndex, two.tabIndex], "the item reached holds the column's one tab stop").toEqual([0, -1]);
		one.dispatchEvent(arrow("End"));
		await settled();
		expect(focused()).toBe(two);
		two.dispatchEvent(arrow("ArrowUp"));
		await settled();
		expect(focused()).toBe(one);
		one.dispatchEvent(arrow("ArrowUp"));
		expect(a.shadowRoot?.activeElement).toBe(titleOf(a));
		const dismissed = vi.fn();
		strip.addEventListener(SHU_EVENT.PANE_DISMISS_NEWEST, dismissed);
		one.dispatchEvent(arrow("Escape"));
		expect(dismissed).toHaveBeenCalledOnce();
		one.dispatchEvent(arrow("Enter"));
		const opened = makePane("D");
		strip.addPane(opened);
		await settled();
		expect(opened.shadowRoot?.activeElement, "a column Enter opened takes the focus").toBe(titleOf(opened));
		one.dispatchEvent(arrow("Enter"));
		one.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }));
		const later = makePane("E");
		strip.addPane(later);
		await settled();
		expect(later.shadowRoot?.activeElement, "a column opened after a press leaves the focus where the person is").toBeNull();
	});

	it("isn't itself focusable, so a press on a column's content starts the keyboard's order there, and its title is its keyboard stop", async () => {
		const pane = makePane("A");
		strip.addPane(pane);
		await pane.updateComplete;
		pane.focus();
		expect(document.activeElement).not.toBe(pane);
		titleOf(pane).focus();
		expect(pane.shadowRoot?.activeElement).toBe(titleOf(pane));
	});

	it("doesn't use collapsed, hidden, docked or non-activating panes as horizontal keyboard targets", async () => {
		const panes = ["A", "collapsed", "hidden", "docked", "controls", "B"].map(makePane);
		for (const pane of panes) strip.addPane(pane);
		itemAt(panes, 1).setMinimized(true);
		itemAt(panes, 2).style.display = "none";
		itemAt(panes, 3).setDocked(true);
		class KeyboardControls extends HTMLElement {
			static activates = false;
		}
		if (!customElements.get("keyboard-controls")) customElements.define("keyboard-controls", KeyboardControls);
		itemAt(panes, 4).appendChild(document.createElement("keyboard-controls"));
		await Promise.all(panes.map((pane) => pane.updateComplete));
		titleOf(itemAt(panes, 0)).dispatchEvent(arrow("ArrowRight"));
		expect(itemAt(panes, 5).shadowRoot?.activeElement).toBe(titleOf(itemAt(panes, 5)));
		expect(activePane.get()).toBe("B");
	});

	it("leaves arrows within a view's shadow controls and modified shortcuts unchanged", async () => {
		const a = makePane("A");
		strip.addPane(a);
		strip.addPane(makePane("B"));
		const view = document.createElement("div");
		a.appendChild(view);
		const input = document.createElement("input");
		view.attachShadow({ mode: "open" }).appendChild(input);
		await a.updateComplete;
		input.focus();
		const native = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, composed: true, cancelable: true });
		input.dispatchEvent(native);
		expect(native.defaultPrevented).toBe(false);
		expect(view.shadowRoot?.activeElement).toBe(input);
		titleOf(a).focus();
		for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
			const event = arrow("ArrowRight", { [modifier]: true });
			titleOf(a).dispatchEvent(event);
			expect(event.defaultPrevented).toBe(false);
		}
		expect(activePane.get()).toBe("A");
		expect(document.activeElement).toBe(a);
	});

	it("leaves a signal naming a pane that is not open yet, which is a restore about to attach it", () => {
		activePane.set("p:Scene:generatedAtTime");
		strip.addPane(makePane("query") as ShuColumnPane & HTMLElement);
		// Claiming "query" here would steal activation from the pane the restore is about to add.
		expect(activePane.get()).toBe("p:Scene:generatedAtTime");
	});

	it("activates a remaining pane when the only active one is removed, and clears when a pane doesn't remain", () => {
		strip.addPane(makePane("A") as ShuColumnPane & HTMLElement);
		strip.addPane(makePane("B") as ShuColumnPane & HTMLElement);
		strip.removePane(0);
		expect(activePane.get()).toBe("B");
		strip.removePane(0);
		expect(activePane.get()).toBeNull();
	});
});

describe("the panes a strip publishes", () => {
	let strip: ShuColumnStrip;

	beforeEach(async () => {
		clearStoredFields(SHU_TAG.COLUMN_PANE);
		activePane.set(null);
		stripPanes.set([]);
		document.body.innerHTML = "";
		strip = new ShuColumnStrip();
		document.body.appendChild(strip);
		await (strip as unknown as { updateComplete: Promise<unknown> }).updateComplete;
	});

	it("publishes the panes it holds, in its order, with the query pane marked, as panes are added and removed", () => {
		const query = new ShuColumnPane();
		query.setAttribute("column-type", "query");
		strip.addPane(query as ShuColumnPane & HTMLElement);
		strip.addPane(makePane("A") as ShuColumnPane & HTMLElement);
		strip.addPane(makePane("B") as ShuColumnPane & HTMLElement);
		expect(stripPanes.get()).toEqual([
			{ key: "query", label: "", query: true, docked: false },
			{ key: "A", label: "A", query: false, docked: false },
			{ key: "B", label: "B", query: false, docked: false },
		]);
		strip.removePane(1);
		expect(
			stripPanes.get().map((pane) => pane.key),
			"a removed pane is not published",
		).toEqual(["query", "B"]);
	});

	it("publishes a pane's label again when its view titles it anew, so the breadcrumb follows it", async () => {
		const pane = makePane("A");
		strip.addPane(pane as ShuColumnPane & HTMLElement);
		pane.setAttribute("label", "invoice-jan2026.txt");
		await vi.waitFor(() => expect(stripPanes.get().map((held) => held.label)).toEqual(["invoice-jan2026.txt"]));
	});

	it("moves activation from a removed pane to a pane that takes it, past a pane whose view doesn't", () => {
		class ActingView extends HTMLElement {
			static activates = false;
		}
		if (!customElements.get("acting-view")) customElements.define("acting-view", ActingView);
		strip.addPane(makePane("A") as ShuColumnPane & HTMLElement);
		const actions = makePane("Actions");
		actions.appendChild(document.createElement("acting-view"));
		strip.addPane(actions as ShuColumnPane & HTMLElement);
		strip.addPane(makePane("B") as ShuColumnPane & HTMLElement);
		activePane.set("B");
		strip.removePane(2);
		expect(activePane.get()).toBe("A");
		for (const type of ["pointerdown", "pointerup"]) actions.dispatchEvent(new PointerEvent(type, { bubbles: true }));
		expect(activePane.get(), "a press in a pane whose view doesn't take activation leaves it where it was").toBe("A");
	});

	it("lays a docked pane out apart from the columns: it isn't last or growing, and the query pane is alone beside it", () => {
		const query = new ShuColumnPane();
		query.setAttribute("column-type", "query");
		strip.addPane(query as ShuColumnPane & HTMLElement);
		const docked = makePane("Actions");
		docked.setDocked(true);
		strip.addPane(docked as ShuColumnPane & HTMLElement);
		strip.layoutColumns();
		expect(docked.hasAttribute(SHU_ATTR.IS_LAST)).toBe(false);
		expect(docked.hasAttribute(SHU_ATTR.GROWS)).toBe(false);
		expect(query.hasAttribute(SHU_ATTR.IS_LAST), "the query pane is the last column").toBe(true);
		expect(query.classList.contains("query-alone"), "and the only one").toBe(true);
		expect(stripPanes.get().find((pane) => pane.key === "Actions")?.docked, "the strip publishes that the pane is docked").toBe(true);
	});

	it("leaves the columns as they are while a docked pane maximizes over them", () => {
		const column = makePane("Column");
		strip.addPane(column as ShuColumnPane & HTMLElement);
		const docked = makePane("Actions");
		docked.setDocked(true);
		strip.addPane(docked as ShuColumnPane & HTMLElement);
		docked.setMaximized(true);
		expect(column.style.display, "the column isn't hidden").toBe("");
		expect(column.isCollapsed).toBe(false);
	});
});

describe("the columns a maximize hides", () => {
	/** A strip that holds the columns A, B and C, and the pane strip the page's panes are changed through. */
	const threeColumns = () => {
		clearStoredFields(SHU_TAG.COLUMN_PANE);
		activePane.set(null);
		document.body.innerHTML = "";
		const strip = new ShuColumnStrip();
		document.body.appendChild(strip);
		const panes = ["A", "B", "C"].map(makePane);
		for (const p of panes) strip.addPane(p as ShuColumnPane & HTMLElement);
		return { strip, panes, paneStrip: pagePaneStrip(strip, PANE_MARKS) };
	};
	const shown = (panes: ShuColumnPane[]) => panes.filter((p) => p.isConnected && p.style.display === "").map((p) => p.dataset.columnKey);

	it("are shown once the maximized column is removed", () => {
		const { strip, panes } = threeColumns();
		itemAt(panes, 1).setMaximized(true);
		expect(shown(panes)).toEqual(["B"]);
		strip.removePane(1);
		expect(shown(panes)).toEqual(["A", "C"]);
	});

	it.each([
		["A", "C"],
		["C", "A"],
	])("are every other column after the maximize moves from %s to %s", (from, to) => {
		const { panes, paneStrip } = threeColumns();
		paneStrip.settle(from, false);
		expect(shown(panes)).toEqual([from]);
		paneStrip.settle(to, false);
		expect(shown(panes)).toEqual([to]);
	});
});

describe("which pane grows into the strip's leftover width", () => {
	let strip: ShuColumnStrip;
	let panes: ShuColumnPane[];

	beforeEach(async () => {
		clearStoredFields(SHU_TAG.COLUMN_PANE);
		activePane.set(null);
		document.body.innerHTML = "";
		strip = new ShuColumnStrip();
		document.body.appendChild(strip);
		await (strip as unknown as { updateComplete: Promise<unknown> }).updateComplete;
		panes = [makePane("A"), makePane("B"), makePane("C")];
		for (const p of panes) strip.addPane(p as ShuColumnPane & HTMLElement);
	});

	const grower = () => panes.find((p) => p.hasAttribute(SHU_ATTR.GROWS))?.getAttribute("label");

	it("is the rightmost pane while that pane can grow", () => {
		expect(grower()).toBe("C");
		expect(itemAt(panes, 2).hasAttribute(SHU_ATTR.IS_LAST), "which is also the rightmost").toBe(true);
	});

	it("moves to the pane before it when the rightmost is collapsed, so the strip doesn't leave a width without a pane to take it", () => {
		minimize(itemAt(panes, 2));
		expect(grower()).toBe("B");
		expect(itemAt(panes, 2).hasAttribute(SHU_ATTR.IS_LAST), "the collapsed one is still the rightmost, it just cannot grow").toBe(true);
	});

	it("skips a run of collapsed columns on the right rather than stopping at the first", () => {
		minimize(itemAt(panes, 2));
		minimize(itemAt(panes, 1));
		expect(grower()).toBe("A");
	});

	it("gives it back when the rightmost column is opened again", () => {
		minimize(itemAt(panes, 2));
		expect(grower()).toBe("B");
		itemAt(panes, 2).setMinimized(false);
		itemAt(panes, 2).dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_MINIMIZE, { detail: { minimized: false }, bubbles: true, composed: true }));
		expect(grower()).toBe("C");
	});
});

describe("the active column's reading width", () => {
	/** A strip of five columns, each of which a share of 150 pixels would leave usable. */
	const FIVE_SHARES = 750;

	beforeEach(() => {
		clearStoredFields(SHU_TAG.COLUMN_PANE);
		activePane.set(null);
		document.body.innerHTML = "";
	});

	function fiveColumns(): { strip: ShuColumnStrip; panes: ShuColumnPane[] } {
		const strip = new ShuColumnStrip();
		document.body.appendChild(strip);
		const panes = ["A", "B", "C", "D", "E"].map(makePane);
		for (const p of panes) strip.addPane(p as ShuColumnPane & HTMLElement);
		Object.defineProperty(strip, "clientWidth", { value: FIVE_SHARES, configurable: true });
		return { strip, panes };
	}

	const collapsed = (panes: ShuColumnPane[]) => panes.filter((p) => p.accordionCollapsed).map((p) => p.getAttribute("label"));

	it("collapses the fewest leftmost columns that give the active column its shares, and keeps every column open without an active one", () => {
		const { strip, panes } = fiveColumns();
		activePane.set(null);
		strip.updateAccordion();
		expect(collapsed(panes), "five equal shares each clear the usable width").toEqual([]);
		activePane.set("C");
		strip.updateAccordion();
		expect(collapsed(panes), "the active column takes two shares, so two columns before it collapse").toEqual(["A", "B"]);
	});

	it("lays the columns out again as the strip changes width", () => {
		const resized = vi.spyOn(pageObservers(), "resizes");
		const { strip, panes } = fiveColumns();
		const relayout = resized.mock.calls.find(([target]) => target === strip)?.[1];
		if (relayout === undefined) throw new Error("the strip doesn't observe its width");
		activePane.set(null);
		relayout();
		expect(collapsed(panes)).toEqual([]);
		Object.defineProperty(strip, "clientWidth", { value: FIVE_SHARES / 2, configurable: true });
		relayout();
		expect(collapsed(panes), "a narrower strip collapses the leftmost columns").toEqual(["A", "B", "C", "D"]);
		Object.defineProperty(strip, "clientWidth", { value: FIVE_SHARES, configurable: true });
		relayout();
		expect(collapsed(panes), "a wider strip opens them").toEqual([]);
		resized.mockRestore();
	});
});
