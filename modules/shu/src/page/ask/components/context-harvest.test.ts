// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { Access, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { aboveLevelSaid, activePaneNotOpenRefusal, harvestChatViewLd } from "./context-harvest.js";
import { activePane } from "../../root.js";
import { SHU_TAG } from "../../../domains/elements.js";

type TView = HTMLElement & { summarizeForContext(): unknown | null };

/** A duck-typed view. The harvester checks for the method and not the class, since each bundle defines its own classes. */
function view(tag: string, summary: unknown | null): TView {
	const el = document.createElement(tag) as TView;
	el.summarizeForContext = () => summary;
	return el;
}

/** A pane whose `label` is also its columnKey. The `activePane` signal holds a pane's columnKey, so a test marks the pane
 *  active by `activePane.set(label)`. The harvester reads the active pane from that signal alone, as with the real strip. */
function pane(label: string | null, ...children: Element[]): HTMLElement {
	const p = document.createElement(SHU_TAG.COLUMN_PANE);
	if (label) {
		p.setAttribute("label", label);
		p.dataset.columnKey = label;
	}
	for (const c of children) p.appendChild(c);
	return p;
}

describe("harvestChatViewLd: the active pane's linked data plus the pane manifest", () => {
	beforeEach(() => {
		activePane.set(null);
	});

	function mount(...panes: HTMLElement[]): void {
		const strip = document.createElement(SHU_TAG.COLUMN_STRIP);
		for (const p of panes) strip.appendChild(p);
		document.body.appendChild(strip);
	}

	it("harvests the pane the activePane signal names, not a pane by position, and appends the manifest of every pane", () => {
		const a = pane("first", view(SHU_TAG.ENTITY_COLUMN, { "@id": "e1" }));
		const b = pane("second", view(SHU_TAG.DOCUMENT_COLUMN, { "@id": "d1" }));
		activePane.set("second");
		mount(a, b);
		const blocks = harvestChatViewLd(document, Access.confidential);
		expect(blocks[0]).toEqual({ "@id": "d1" });
		const manifest = blocks.at(-1) as { "@type"?: string; name: string; totalItems: number; items: Array<{ name: string; component: string; active: boolean }> };
		expect(manifest["@type"], "a block a page carries doesn't claim a type, since what it describes isn't persisted").toBeUndefined();
		expect(manifest.name).toContain("every open column in the workspace");
		expect(manifest.totalItems).toBe(2);
		expect(manifest.items).toEqual([
			{ name: "first", component: SHU_TAG.ENTITY_COLUMN, active: false },
			{ name: "second", component: SHU_TAG.DOCUMENT_COLUMN, active: true },
		]);
	});

	it("finds a view nested inside a wrapper, and takes only the top-most summarizer of a composite view", () => {
		const inner = view(SHU_TAG.GRAPH_SCENE, { "@id": "scene" });
		const host = view(SHU_TAG.POLYMORPHIC_GRAPH_VIEW, { "@id": "graph" });
		host.appendChild(inner);
		const wrapper = document.createElement("div");
		wrapper.appendChild(host);
		const p = pane("graph", wrapper);
		activePane.set("graph");
		mount(p);
		const blocks = harvestChatViewLd(document, Access.confidential);
		// The harvest carries only the host's summary. The host's summary covers its nested scene.
		expect(blocks.filter((b) => (b as { "@id"?: string })["@id"] === "graph")).toHaveLength(1);
		expect(blocks.filter((b) => (b as { "@id"?: string })["@id"] === "scene")).toHaveLength(0);
	});

	it("leaves out the summary of a view that shows what was read above the turn's level, and states that it did", () => {
		const at = (turn: AccessLevel, summaryLevel?: AccessLevel) => {
			document.body.replaceChildren();
			mount(pane("shown", Object.assign(view(SHU_TAG.ENTITY_COLUMN, { "@id": "record" }), summaryLevel === undefined ? {} : { summaryLevel })));
			activePane.set("shown");
			return harvestChatViewLd(document, turn)[0];
		};
		const leftOut = { name: aboveLevelSaid(SHU_TAG.ENTITY_COLUMN, Access.confidential, Access.disclosed) };
		expect(at(Access.disclosed, Access.confidential)).toEqual(leftOut);
		expect(at(Access.disclosed), "a view that states no level is taken as confidential").toEqual(leftOut);
		expect(at(Access.disclosed, Access.disclosed)).toEqual({ "@id": "record" });
		expect(at(Access.confidential)).toEqual({ "@id": "record" });
	});

	it("a null summary doesn't contribute a block; the manifest still lists the pane", () => {
		const p = pane("controls", view(SHU_TAG.VIEWS_PICKER, null));
		activePane.set("controls");
		mount(p);
		const blocks = harvestChatViewLd(document, Access.confidential);
		expect(blocks).toHaveLength(1); // manifest only
		expect((blocks[0] as { items: unknown[] }).items).toHaveLength(1);
	});

	it("omits a pane from the manifest when the reader acts on other views through its view", () => {
		const column = pane("first", view(SHU_TAG.ENTITY_COLUMN, { "@id": "e1" }));
		const actions = Object.assign(pane("Actions", view(SHU_TAG.ACTIONS_BAR, null)), { activates: false });
		activePane.set("first");
		mount(column, actions);
		const manifest = harvestChatViewLd(document, Access.confidential).at(-1) as { totalItems: number; items: Array<{ name: string }> };
		expect(manifest.items.map((item) => item.name)).toEqual(["first"]);
		expect(manifest.totalItems).toBe(1);
	});

	it("harvests the active pane when the reader acts on other views through it", () => {
		const column = pane("first", view(SHU_TAG.ENTITY_COLUMN, { "@id": "e1" }));
		const actions = Object.assign(pane("Actions", view(SHU_TAG.ACTIONS_BAR, { "@id": "a1", exchanges: [{ "@id": "x1" }] })), { activates: false });
		activePane.set("Actions");
		mount(column, actions);
		const blocks = harvestChatViewLd(document, Access.confidential);
		// The harvest carries the bar's summary, since the bar's pane is active. The manifest lists only the columns.
		expect(blocks.some((b) => (b as { "@id"?: string })["@id"] === "a1")).toBe(true);
		const manifest = blocks.at(-1) as { totalItems: number; items: Array<{ name: string }> };
		expect(manifest.items.map((item) => item.name)).toEqual(["first"]);
		expect(manifest.totalItems).toBe(1);
	});

	it("returns empty when a strip isn't mounted", () => {
		expect(harvestChatViewLd(document, Access.confidential)).toEqual([]);
	});
});

/**
 * Fault case: the Ask pane shows a response stating that a pane isn't selected while a column view is selected on screen.
 *
 * The harvester resolves the active pane by matching `activePane` against each pane's key. The signal can hold a key that
 * doesn't match an open pane: a key never set for this strip, or the key of a closed pane. A harvest with that key would
 * produce a manifest with every pane inactive and without content, and the model's response would state that a pane isn't
 * selected. With panes open, one of them is the active pane. A key that doesn't match one is a fault in the signal, so the
 * harvester throws an error that names the key and the open panes.
 */

describe("harvestChatViewLd: an activePane key that doesn't match an open pane", () => {
	beforeEach(() => {
		activePane.set(null);
	});

	function mount(...panes: HTMLElement[]): void {
		const strip = document.createElement(SHU_TAG.COLUMN_STRIP);
		for (const p of panes) strip.appendChild(p);
		document.body.appendChild(strip);
	}

	it("names the signal's value and every open pane's key when it doesn't match one of them", () => {
		const a = pane("first", view(SHU_TAG.ENTITY_COLUMN, { "@id": "e1" }));
		const b = pane("second", view(SHU_TAG.DOCUMENT_COLUMN, { "@id": "d1" }));
		// The key of a closed pane, or a key from a previous strip, doesn't match an open pane.
		activePane.set("a-pane-that-closed");
		mount(a, b);
		// The error names the key and the open panes, so a developer can find the writer that set the key.
		expect(() => harvestChatViewLd(document, Access.confidential)).toThrow(activePaneNotOpenRefusal("a-pane-that-closed", ["first", "second"]));
	});

	it("throws when the signal was never set, so a model's prompt doesn't state that a pane isn't selected", () => {
		mount(pane("first", view(SHU_TAG.ENTITY_COLUMN, { "@id": "e1" })));
		expect(() => harvestChatViewLd(document, Access.confidential)).toThrow(activePaneNotOpenRefusal(null, ["first"]));
	});
});
