// @vitest-environment jsdom
/**
 * Behaviour contract for shu-column-pane + shu-column-strip header buttons + maximize.
 *
 * The user-facing complaints these tests pin down:
 *   - minimize click reflects `collapsed` host attribute (column shrinks via CSS rule)
 *   - maximize click reflects `data-maximized` host attribute and bubbles COLUMN_MAXIMIZE
 *   - a pane's inline flex is derived from its full state (width, is-last, maximized, collapsed),
 *     so a maximize or is-last phase never destroys a stored width
 *   - width + minimize persist per column key and restore on a fresh pane (the reload contract)
 *   - controls-toggle and pin click reflect `aria-pressed` so the SHU base style highlights
 *   - rightmost pane gets the `is-last` host attribute when added to the strip
 *   - collapsed, a pane renders its spine slot and not its default one, so a column's main view is not rendered
 *     while it is collapsed and its spine view is not rendered while it is not
 */
import { pageConcern, SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { describe, it, expect, beforeEach, beforeAll, onTestFinished, vi } from "vitest";
import { ShuColumnPane } from "./shu-column-pane.js";
import { ShuColumnStrip } from "./shu-column-strip.js";
import { SHU_EVENT, SHU_ATTR, SHU_TAG, SPINE_SLOT } from "../../domains/elements.js";
import { pagePreferences } from "../root.js";
import { clearStoredFields, newPage, serveThePage, storeFields } from "../../test/setup.js";
import { pageDrawer, returnedPlaces } from "../controllers/page-cell-controller.js";
import { NO_PLACES } from "../domains/entry-places.js";
import { paneKeyOf } from "../derivations/pane-kinds.js";
import { PAGE_DRAWER } from "../domains/settings.js";
import { declareCatalog } from "../../test/catalog-fixture.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { ShuActionsBar } from "./shu-actions-bar.js";

/** A view that states whether it shows its own controls, which a view reads of itself. */
class ShuControlledView extends ShuEntityColumn {
	get showsControls(): boolean {
		return this.columnActive;
	}
}
customElements.define("shu-controlled-view-test", ShuControlledView);
import { ShuTypeColumn } from "./shu-type-column.js";
import type { EntityColumnSchema } from "../../domains/schemas.js";
import { applyTapTarget, findTapTarget, SHOW_CONTROLS_FIELD, ShowControlsSchema, ShuElement } from "./shu-element.js";
import type { TTapAction } from "../../domains/elements.js";
import { endPage } from "../adapters/page-held.js";
import { ShuScrollbar } from "./shu-scrollbar.js";
import { html } from "lit";
import { ViewDrawerController, type TViewDrawerUpdate } from "../controllers/view-drawer-controller.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** Flush any pending debounced persistence and clear the pane's stored fields so tests are isolated. */
function resetPanePrefs(): void {
	clearStoredFields(SHU_TAG.COLUMN_PANE);
}

// A pane updates while it is in the page, and a pane doesn't update after it leaves the page: every case ends with the panes it
// mounted removed, so they don't render while the test environment closes.

/** jsdom doesn't lay out elements, so a strip's width is stated: the pane converts between its share and pixels against it. */
function stripWidth(el: HTMLElement, px: number): void {
	Object.defineProperty(el, "clientWidth", { value: px, configurable: true });
}

function makePane(label = "Test", columnType = "entity"): ShuColumnPane {
	const pane = new ShuColumnPane();
	pane.setAttribute("label", label);
	pane.setAttribute("column-type", columnType);
	pane.dataset.columnKey = label;
	return pane;
}

/** Applies `action` to what a press on the title of `pane` reaches: the pane's view where the view takes the action, else the pane. */
function pressTitle(pane: ShuColumnPane, action: TTapAction): void {
	const target = findTapTarget([pane], action);
	if (target === null) throw new Error(`neither the pane nor its view takes ${action}`);
	applyTapTarget([pane], target, action);
}

async function nextFrame(el: HTMLElement): Promise<void> {
	const liteEl = el as unknown as { updateComplete?: Promise<unknown> };
	if (liteEl.updateComplete) await liteEl.updateComplete;
}

describe("shu-column-pane tap actions", () => {
	let pane: ShuColumnPane;

	beforeEach(async () => {
		newPage();
		resetPanePrefs();
		pane = makePane();
		document.body.appendChild(pane);
		await nextFrame(pane);
	});

	describe("pane declaration details", () => {
		it("shows the declaration and marks its view only while the inspect tap action holds", async () => {
			declareCatalog({ persisted: {}, references: {}, targets: {} });
			const view = new ShuEntityColumn();
			pane.appendChild(view);
			document.body.appendChild(pane);
			const declaration = () => pane.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["pane-declaration"]));
			try {
				await nextFrame(pane);
				expect(declaration()).toBeNull();
				expect(view.hasAttribute(SHU_ATTR.SHOW_DETAILS)).toBe(false);
				pane.applyTapAction("inspect");
				await nextFrame(pane);
				expect(declaration()).not.toBeNull();
				expect(view.hasAttribute(SHU_ATTR.SHOW_DETAILS)).toBe(true);
				expect(declaration()?.querySelector(targetSelector(SHU_TARGETS["pane-declaration-schema"]))?.textContent, "the view's state schema").toContain("showControls");
				expect(declaration()?.querySelector(targetSelector(SHU_TARGETS["pane-declaration-explain"])), "the explain control is offered for a view that presents records").toBeNull();
				const summarize = vi.spyOn(view, "summarizeForContext");
				const summary = declaration()?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["pane-declaration-summary"]));
				expect(
					[declaration()?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["pane-declaration-schema"]))?.open, summary?.open],
					"schema and summary start closed",
				).toEqual([false, false]);
				await nextFrame(pane);
				expect(summarize, "a render doesn't read the summary").not.toHaveBeenCalled();
				if (summary === null || summary === undefined) throw new Error("the inspection offers the summary");
				summary.open = true;
				summary.dispatchEvent(new Event("toggle"));
				await nextFrame(pane);
				expect(summarize, "opening the summary reads it once").toHaveBeenCalledOnce();
				pane.applyTapAction("inspect");
				await nextFrame(pane);
				expect(declaration()).toBeNull();
				expect(view.hasAttribute(SHU_ATTR.SHOW_DETAILS)).toBe(false);
			} finally {
				endPage();
			}
		});

		it("keeps the Schema disclosure open on a fresh pane of the same column, as a reload restores it", async () => {
			declareCatalog({ persisted: {}, references: {}, targets: {} });
			const schemaOf = (shown: ShuColumnPane) => shown.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["pane-declaration-schema"]));
			const inspected = async (shown: ShuColumnPane): Promise<HTMLDetailsElement> => {
				shown.appendChild(new ShuEntityColumn());
				document.body.appendChild(shown);
				await nextFrame(shown);
				if (!shown.state.details) shown.applyTapAction("inspect");
				await nextFrame(shown);
				const schema = schemaOf(shown);
				if (schema === null || schema === undefined) throw new Error("the inspection offers the schema");
				return schema;
			};
			try {
				const schema = await inspected(pane);
				schema.open = true;
				schema.dispatchEvent(new Event("toggle"));
				await nextFrame(pane);
				pagePreferences().flush();
				pane.remove();
				expect((await inspected(makePane())).open).toBe(true);
			} finally {
				endPage();
			}
		});

		it("shows the states a view states of its record in their own row, so the label column holds only labels", async () => {
			declareCatalog({ persisted: {}, references: {}, targets: {} });
			const view = new ShuEntityColumn();
			vi.spyOn(view, "inspectionStates").mockReturnValue(html`<div class="claim">a claim whose test is a long sentence that a label column would widen to</div>`);
			pane.appendChild(view);
			document.body.appendChild(pane);
			try {
				pane.applyTapAction("inspect");
				await nextFrame(pane);
				const list = pane.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["pane-declaration"])} dl`);
				expect([...(list?.children ?? [])].filter((child) => child.localName !== "dt" && child.localName !== "dd").map((child) => child.outerHTML)).toEqual([]);
				expect(list?.querySelector(targetSelector(SHU_TARGETS["pane-declaration-states"]))?.textContent).toContain("a claim whose test");
			} finally {
				endPage();
			}
		});

		it("shows the component tag, declared title, concern and both source URLs", async () => {
			const ui = { component: SHU_TAG.ENTITY_COLUMN, summary: "Record view", inspects: "A record pane", js: "/assets/entity.js" };
			const source = { package: "@haibun/shu", path: "modules/shu/src/page/components/shu-entity-column.ts", line: 1, href: "https://example.test/entity.ts#L1" };
			declareCatalog({ persisted: {}, references: {}, targets: {} }, { entity: { ui, _links: { source } } });
			const pane = makePane();
			pane.appendChild(new ShuEntityColumn());
			document.body.appendChild(pane);
			try {
				pane.applyTapAction("inspect");
				await nextFrame(pane);
				const details = pane.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["pane-declaration"]));
				expect(details?.querySelector(targetSelector(SHU_TARGETS["pane-declaration-tag"]))?.textContent).toBe(SHU_TAG.ENTITY_COLUMN);
				expect(details?.querySelector(targetSelector(SHU_TARGETS["pane-declaration-title"]))?.textContent).toBe(ui.summary);
				expect(details?.querySelector(targetSelector(SHU_TARGETS["pane-declaration-concern"]))?.textContent).toBe("entity");
				expect(details?.querySelector(targetSelector(SHU_TARGETS["pane-component-source"]))?.getAttribute("href")).toBe(ui.js);
				expect(details?.querySelector(targetSelector(SHU_TARGETS["pane-declaration-source"]))?.getAttribute("href")).toBe(source.href);
			} finally {
				endPage();
			}
		});

		it("links the type a pane presents through its declared domain", async () => {
			serveThePage();
			declareCatalog({ persisted: {}, references: {}, targets: {} });
			const view = new ShuTypeColumn();
			pane.appendChild(view);
			document.body.appendChild(pane);
			try {
				await view.open("Email");
				pane.applyTapAction("inspect");
				await nextFrame(pane);
				const type = pane.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["pane-declaration-type"]));
				expect(type?.getAttribute("kind")).toBe("domain");
				expect(JSON.parse(type?.getAttribute("linkTarget") ?? "{}")).toEqual({ domain: "Email" });
			} finally {
				endPage();
			}
		});
	});

	const tap = async (action: "close" | "minimize" | "maximize" | "pin" | "position" | "settings") => {
		pressTitle(pane, action);
		await nextFrame(pane);
	};

	it("keeps its accessible name and current state synchronized before the next render", async () => {
		pane.setAttribute("label", "Reading");
		expect(pane.getAttribute(SHU_ATTR.ARIA_LABEL)).toBe(pane.state.label);
		pane.setAttribute("active", "");
		expect(pane.getAttribute(SHU_ATTR.ARIA_CURRENT)).toBe("true");
		pane.removeAttribute("active");
		expect(pane.getAttribute(SHU_ATTR.ARIA_CURRENT)).toBe("false");
		await nextFrame(pane);
	});

	it("states a pinned or minimized pane through its title's tooltip and expanded state, and the undo's tooltip", async () => {
		pane.setAttribute("label", "Reading");
		pane.setActive(true);
		await tap("pin");
		const title = () => pane.renderRoot.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["pane-label"]));
		expect([title()?.title, title()?.getAttribute(SHU_ATTR.ARIA_EXPANDED)]).toEqual(["Reading: pinned", "true"]);
		expect(pane.renderRoot.querySelector<HTMLButtonElement>("button[data-tap-undo='pin']")?.title).toBe("pinned; Undo pin");
		await tap("minimize");
		expect([title()?.title, title()?.getAttribute(SHU_ATTR.ARIA_EXPANDED)]).toEqual(["Reading: minimized, pinned", "false"]);
		await tap("minimize");
		await tap("pin");
		expect(title()?.title, "a pane in its ordinary state is titled by its label").toBe("Reading");
	});

	it("minimize toggles collapsed + data-minimized host attributes", async () => {
		expect(pane.hasAttribute("collapsed")).toBe(false);
		await tap("minimize");
		expect(pane.hasAttribute("collapsed")).toBe(true);
		expect(pane.hasAttribute(SHU_ATTR.DATA_MINIMIZED)).toBe(true);
		await tap("minimize");
		expect(pane.hasAttribute("collapsed")).toBe(false);
		expect(pane.hasAttribute(SHU_ATTR.DATA_MINIMIZED)).toBe(false);
	});

	it("maximize dispatches column-maximize with detail", async () => {
		let seen: { maximized: boolean } | null = null;
		pane.addEventListener(SHU_EVENT.COLUMN_MAXIMIZE, (e) => {
			seen = (e as CustomEvent).detail;
		});
		await tap("maximize");
		expect(pane.hasAttribute(SHU_ATTR.DATA_MAXIMIZED)).toBe(true);
		expect(seen).toEqual({ maximized: true });
	});

	it("controls-toggle sets data-show-controls on the slotted child", async () => {
		const child = new ShuEntityColumn();
		pane.appendChild(child);
		pane.setMinimized(true);
		await nextFrame(pane);
		await tap("settings");
		expect(child.hasAttribute(SHU_ATTR.SHOW_CONTROLS)).toBe(true);
		await tap("settings");
		expect(child.hasAttribute(SHU_ATTR.SHOW_CONTROLS)).toBe(false);
	});

	it("pin toggles host pinned attribute", async () => {
		await tap("pin");
		expect(pane.hasAttribute("pinned")).toBe(true); // presence is what the pane strip's prune reads; the value is not significant
		await tap("pin");
		expect(pane.hasAttribute("pinned")).toBe(false); // unpin removes it
	});

	it("shows its actions control and applied actions in its header only while active", async () => {
		pageDrawer.set(null);
		await tap("pin");
		expect(pane.renderRoot.querySelector("button[data-tap-undo]")).toBeNull();
		pane.setActive(true);
		await nextFrame(pane);
		const undo = pane.renderRoot.querySelector<HTMLButtonElement>(".pane-header .tap-undo-group button[data-tap-undo='pin']");
		expect(undo).not.toBeNull();
		undo?.click();
		await nextFrame(pane);
		expect(pane.hasAttribute("pinned")).toBe(false);
		expect(pane.renderRoot.querySelector("button[data-tap-undo]")).toBeNull();
		const actionControl = pane.renderRoot.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["pane-actions"]));
		expect(actionControl).not.toBeNull();
		expect(actionControl?.textContent.trim()).toBe(SHU_SYMBOLS.columnActions.glyph);
		expect(actionControl?.closest(".pane-header")).not.toBeNull();
		actionControl?.click();
		await nextFrame(pane);
		expect(pageDrawer.get()).toBe(PAGE_DRAWER.COLUMN_ACTIONS);
		expect(actionControl?.getAttribute("aria-expanded")).toBe("true");
		pane.setActive(false);
		await nextFrame(pane);
		expect(pane.renderRoot.querySelector(targetSelector(SHU_TARGETS["pane-actions"]))).toBeNull();
		pageDrawer.set(null);
	});

	it("shows a view's controls only while its pane is active, at any depth", async () => {
		const view = pane.appendChild(new ShuControlledView());
		const host = view.renderRoot.appendChild(document.createElement("div"));
		const nested = host.appendChild(new ShuControlledView());
		const shows = (element: ShuControlledView): boolean => element.showsControls;
		pane.setActive(true);
		await nextFrame(pane);
		expect([shows(view), shows(nested)]).toEqual([true, true]);
		pane.setActive(false);
		await nextFrame(pane);
		expect([shows(view), shows(nested)]).toEqual([false, false]);
	});

	it("keeps its view's settings open until a person closes them, whatever else the page does", async () => {
		class ShuSettledView extends ShuElement<typeof ShowControlsSchema> {
			static override attributeFields = SHOW_CONTROLS_FIELD;
			static override persistFields = ["showControls"];
			constructor() {
				super(ShowControlsSchema, { showControls: false });
			}
			summarizeForContext() {
				return null;
			}
			override render() {
				return html``;
			}
		}
		const tag = "shu-settled-view-test";
		customElements.define(tag, ShuSettledView);
		onTestFinished(() => clearStoredFields(tag));
		let view = pane.appendChild(new ShuSettledView());
		pane.setActive(true);
		await nextFrame(pane);
		view.applyTapAction("settings");
		const happenings: Array<[string, () => void]> = [
			["another pane becomes active", () => pane.setActive(false)],
			["the pane becomes active again", () => pane.setActive(true)],
			["the pane is minimized", () => pane.applyTapAction("minimize")],
			["the pane opens again", () => pane.applyTapAction("minimize")],
			["the view shows a saved scene", () => view.applySceneState({})],
			["the view shows a scene saved with its settings closed", () => view.applySceneState({ showControls: false })],
			["the page moves the view", () => pane.appendChild(view)],
			[
				"the page makes the view again",
				() => {
					view.remove();
					view = pane.appendChild(new ShuSettledView());
				},
			],
		];
		for (const [what, happen] of happenings) {
			happen();
			await nextFrame(pane);
			await nextFrame(view);
			expect(view.isTapActionApplied("settings"), what).toBe(true);
		}
		expect(view.captureSceneState(), "a scene holds what the view shows, and not whether its settings are open").toEqual({});
		view.applyTapAction("settings");
		expect(view.isTapActionApplied("settings"), "the person closes them").toBe(false);
	});

	it("holds one settings control in its title bar, Undo Settings, while its view's settings show, which opens their drawer and closes them", async () => {
		class ShuSettingsView extends ShuEntityColumn {
			readonly settings = new ViewDrawerController(this, {
				concern: pageConcern("question-settings"),
				title: "View settings",
				shown: () => this.state.showControls,
				setShown: (showControls) => this.setState({ showControls }),
				content: () => html`settings`,
			});
		}
		customElements.define("shu-settings-view-test", ShuSettingsView);
		const view = pane.appendChild(new ShuSettingsView());
		const settingsControls = () =>
			pane.renderRoot.querySelectorAll<HTMLButtonElement>(
				`.pane-header ${targetSelector(SHU_TARGETS["tap-action-settings"])}, .pane-header ${targetSelector(SHU_TARGETS["tap-undo"]("settings"))}`,
			);
		const opened = new Promise<HTMLElement>((resolve) =>
			view.addEventListener(SHU_EVENT.VIEW_DRAWER, (e) => {
				const drawer = (e as CustomEvent<TViewDrawerUpdate>).detail;
				if (drawer.shown) resolve(drawer.control);
			}),
		);
		pane.setActive(true);
		await nextFrame(pane);
		expect(settingsControls()).toHaveLength(0);
		pressTitle(pane, "settings");
		await nextFrame(pane);
		await nextFrame(view);
		const [undo] = settingsControls();
		expect(settingsControls()).toHaveLength(1);
		expect([undo?.dataset.concern, undo?.dataset.concernKey]).toEqual([SHU_CONCERNS["tap-undo"], "settings"]);
		expect(await opened).toBe(undo);
		undo?.click();
		await nextFrame(pane);
		expect(view.state.showControls).toBe(false);
		expect(settingsControls()).toHaveLength(0);
	});

	it("shows the controls of a view whose pane never takes activation, as the actions bar's", async () => {
		class ShuActingView extends ShuControlledView {
			static override activates = false;
		}
		customElements.define("shu-acting-view-test", ShuActingView);
		const view = pane.appendChild(new ShuActingView());
		await nextFrame(pane);
		expect(pane.state.active).toBe(false);
		expect(view.showsControls).toBe(true);
	});

	it("shows and undoes the actions bar pane's applied states without activating it", async () => {
		declareCatalog({ persisted: {}, references: {}, targets: {} });
		pane.appendChild(new ShuActionsBar());
		await nextFrame(pane);
		expect(pane.state.active).toBe(false);
		expect(pane.renderRoot.querySelector(targetSelector(SHU_TARGETS["pane-actions"]))).not.toBeNull();
		for (const action of ["inspect", "pin", "maximize"] as const) {
			pane.applyTapAction(action);
			await nextFrame(pane);
			expect(pane.isTapActionApplied(action)).toBe(true);
			const undo = pane.renderRoot.querySelector<HTMLButtonElement>(`.pane-header button[data-tap-undo='${action}']`);
			expect(undo, `undo ${action}`).not.toBeNull();
			undo?.click();
			await nextFrame(pane);
			expect(pane.isTapActionApplied(action)).toBe(false);
			expect(pane.renderRoot.querySelector(`.pane-header button[data-tap-undo='${action}']`)).toBeNull();
			expect(pane.state.active).toBe(false);
		}
	});

	it("uses the virtual rail and the same edge for vertical scrolling and horizontal resizing", async () => {
		const strip = document.createElement("div");
		const sibling = makePane("Sibling");
		const rail = new ShuScrollbar();
		stripWidth(strip, 500);
		Object.defineProperty(pane, "offsetWidth", { value: 200, configurable: true });
		Object.defineProperty(sibling, "offsetWidth", { value: 100, configurable: true });
		strip.append(pane, sibling);
		pane.append(rail);
		document.body.append(strip);
		await nextFrame(pane);
		const seek = vi.spyOn(rail, "seekAt");
		const handle = pane.renderRoot.querySelector<HTMLElement>(".resize-handle");
		if (!handle) throw new Error("the pane didn't render its resize edge");
		const down = (x: number, y: number) => handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerId: 1, clientX: x, clientY: y }));
		const move = (x: number, y: number) => document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: x, clientY: y }));
		const up = (x: number, y: number) => document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: x, clientY: y }));

		pane.setMaximized(true);
		down(300, 100);
		move(301, 130);
		expect(seek).toHaveBeenCalledWith(130);
		expect(pane.state.width).toBeUndefined();
		expect(pane.state.maximized).toBe(true);
		up(301, 130);

		down(300, 100);
		move(320, 101);
		expect(pane.state.width).toBeCloseTo(0.44);
		expect(pane.state.maximized).toBe(false);
		up(320, 101);

		pane.setWidth(undefined);
		Object.defineProperty(pane, "offsetWidth", { value: 200, configurable: true });
		down(300, 100);
		move(260, 101);
		expect(pane.state.width).toBeCloseTo(0.32);
		up(260, 101);
	});

	it("close dispatches column-close (it doesn't remove the DOM node on its own, the pane machine owns that)", async () => {
		let closed = false;
		pane.addEventListener(SHU_EVENT.COLUMN_CLOSE, () => {
			closed = true;
		});
		await tap("close");
		expect(closed).toBe(true);
		expect(pane.isConnected).toBe(true);
	});

	it("a width is a share of the strip, so it renders as a percentage and never as the pixels of another window", () => {
		stripWidth(pane.parentElement as HTMLElement, 1000);
		pane.setWidth(0.32);
		expect(pane.style.flex).toBe("0 0 32.000%");
		pane.setWidth(undefined);
		expect(pane.style.flex).toBe("");
	});

	it("caps a share at what the strip can give, so one restored from a wider window cannot crush the others", () => {
		const strip = pane.parentElement as HTMLElement;
		stripWidth(strip, 1000);
		const sibling = makePane("Other");
		strip.appendChild(sibling);
		pane.setWidth(1);
		// The sibling keeps a usable minimum: this pane renders at the rest, not at the whole strip.
		expect(Number.parseFloat(pane.style.flex.replace("0 0 ", ""))).toBeLessThan(100);
	});

	it("fixedWidth is that share in the strip's own pixels, which is what the accordion counts as fixed", () => {
		stripWidth(pane.parentElement as HTMLElement, 1000);
		expect(pane.fixedWidth).toBeUndefined();
		pane.setWidth(0.32);
		expect(pane.fixedWidth).toBe(320);
		pane.setWidth(undefined);
		expect(pane.fixedWidth).toBeUndefined();
	});

	it("the growing pane renders flexible but keeps its stored width, reapplying it when it stops growing", () => {
		stripWidth(pane.parentElement as HTMLElement, 1000);
		pane.setWidth(0.32);
		pane.toggleAttribute(SHU_ATTR.GROWS, true);
		expect(pane.style.flex).toBe("");
		expect(pane.fixedWidth).toBeUndefined();
		pane.toggleAttribute(SHU_ATTR.GROWS, false);
		expect(pane.style.flex).toBe("0 0 32.000%");
		expect(pane.fixedWidth).toBe(320);
	});

	it("being rightmost is not what makes a pane grow, since the rightmost pane can be collapsed", () => {
		// The two were once one attribute, which is how a collapsed rightmost column left the strip's remaining width
		// without a column to take it. `is-last` drops the resize handle and the right border; `grows` takes the leftover width.
		stripWidth(pane.parentElement as HTMLElement, 1000);
		pane.setWidth(0.32);
		pane.toggleAttribute(SHU_ATTR.IS_LAST, true);
		expect(pane.style.flex, "rightmost and not marked as growing keeps its own width").toBe("0 0 32.000%");
	});

	it("persists width, minimize, and pin per column key and restores all on a fresh pane with that key (the reload contract)", async () => {
		await tap("pin"); // pin the column
		stripWidth(pane.parentElement as HTMLElement, 1000);
		pane.setWidth(0.28);
		pane.setMinimized(true);
		pagePreferences().flush();
		const again = makePane(); // same label → same columnKey
		document.body.appendChild(again);
		await nextFrame(again);
		stripWidth(again.parentElement as HTMLElement, 1000);
		expect(again.fixedWidth).toBe(280);
		expect(again.hasAttribute(SHU_ATTR.DATA_MINIMIZED)).toBe(true);
		expect(again.hasAttribute("collapsed")).toBe(true);
		expect(again.hasAttribute("pinned")).toBe(true); // pin survives reload and re-asserts the attribute the pane strip's prune reads
	});

	it("drops a closed column's width, minimize and pin, so reopening one is a new column, not the dismissed one", async () => {
		await tap("pin");
		pane.setWidth(280);
		pane.setMinimized(true);
		await tap("close"); // the reader dismisses the column
		pagePreferences().flush(); // a pending write must not restore what the close dropped
		const again = makePane(); // same label → same columnKey
		document.body.appendChild(again);
		await nextFrame(again);
		expect(again.hasAttribute("pinned")).toBe(false);
		expect(again.hasAttribute(SHU_ATTR.DATA_MINIMIZED)).toBe(false);
		expect(again.fixedWidth).toBeUndefined();
	});

	it("an explicit pre-attach state (a URL-hash flag) outranks the remembered value; untouched fields still restore", async () => {
		stripWidth(pane.parentElement as HTMLElement, 1000);
		pane.setWidth(0.28); // persists { width: 0.28, minimized: false }
		pagePreferences().flush();
		const again = makePane();
		again.setMinimized(true); // hash flag ~min applied before attach
		document.body.appendChild(again);
		await nextFrame(again);
		expect(again.hasAttribute(SHU_ATTR.DATA_MINIMIZED)).toBe(true);
		stripWidth(again.parentElement as HTMLElement, 1000);
		expect(again.fixedWidth).toBe(280);
	});

	it("resizing a maximized pane takes it out of maximize and applies the width, rather than discarding the drag", () => {
		// A maximized pane renders flex:1, so a drag that only set a width was silently dropped: the handle was there, the
		// cursor showed col-resize, and the pane didn't resize.
		stripWidth(pane.parentElement as HTMLElement, 1000);
		let maximizeEvent: { maximized: boolean } | null = null;
		pane.addEventListener(SHU_EVENT.COLUMN_MAXIMIZE, (e) => {
			maximizeEvent = (e as CustomEvent).detail;
		});
		pane.setMaximized(true);
		expect(pane.style.flex.replace(/\s+/g, " ")).toMatch(/^(1|1 1 0%?)$/);
		const handle = pane.shadowRoot?.querySelector(".resize-handle") as HTMLElement;
		handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, clientX: 100 }));
		document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 400 }));
		document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
		expect(pane.hasAttribute(SHU_ATTR.DATA_MAXIMIZED)).toBe(false);
		expect((maximizeEvent as unknown as { maximized: boolean } | null)?.maximized).toBe(false); // the strip receives it, so the panes it hid come back
		expect(pane.style.flex).toBe("0 0 30.000%");
	});

	it("resize handle drag updates inline flex as the pointer moves and reports the width when it is released", () => {
		// jsdom does not lay out, so offsetWidth starts at 0 and the drag's 160px is the whole width; the stated strip
		// width is the whole of which those pixels become a share.
		stripWidth(pane.parentElement as HTMLElement, 1000);
		const handle = pane.shadowRoot?.querySelector(".resize-handle") as HTMLElement;
		expect(handle).toBeTruthy();
		let resized: { width: number | undefined } | null = null;
		pane.addEventListener(SHU_EVENT.COLUMN_RESIZE, (e) => {
			resized = (e as CustomEvent).detail;
		});
		handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, clientX: 100 }));
		document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 260 }));
		expect(pane.style.flex).toBe("0 0 16.000%"); // 160px dragged, as a share of the 1000px strip
		document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
		expect(resized).not.toBeNull();
		expect(typeof (resized as unknown as { width: number }).width).toBe("number");
	});
});

describe("shu-column-strip maximize + is-last", () => {
	let strip: ShuColumnStrip;

	beforeEach(async () => {
		strip = new ShuColumnStrip();
		document.body.appendChild(strip);
		await nextFrame(strip);
	});

	const addPane = async (label: string): Promise<ShuColumnPane> => {
		const pane = makePane(label);
		strip.addPane(pane);
		await nextFrame(pane);
		await nextFrame(strip);
		return pane;
	};

	it("marks the rightmost pane with is-last; previous rightmost loses it", async () => {
		const a = await addPane("A");
		expect(a.hasAttribute(SHU_ATTR.IS_LAST)).toBe(true);
		const b = await addPane("B");
		expect(a.hasAttribute(SHU_ATTR.IS_LAST)).toBe(false);
		expect(b.hasAttribute(SHU_ATTR.IS_LAST)).toBe(true);
	});

	it("opening a column while another is maximized ends the maximize, so both are visible", async () => {
		// A maximized column is the only one visible: the panes present at the moment of maximize are hidden. A column
		// opened afterwards, a second col= in the hash, a column opened from a view, was left on screen beside the
		// maximized one, which isn't either state. It was opened to be read, so the maximize ends.
		const a = await addPane("A");
		a.setMaximized(true);
		await nextFrame(strip);
		const late = await addPane("Late");
		await nextFrame(strip);
		expect(a.hasAttribute(SHU_ATTR.DATA_MAXIMIZED)).toBe(false);
		expect(late.style.display).not.toBe("none");
		expect(a.style.display).not.toBe("none");
	});

	it("maximize hides every other pane (display:none), clears inline flex on the max pane, restores both on un-maximize", async () => {
		const a = await addPane("A");
		const b = await addPane("B");
		stripWidth(a.parentElement as HTMLElement, 1000);
		a.setWidth(0.32);
		expect(a.style.flex).toBe("0 0 32.000%");
		a.setAttribute(SHU_ATTR.DATA_MAXIMIZED, "");
		a.dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_MAXIMIZE, { detail: { maximized: true }, bubbles: true, composed: true }));
		await nextFrame(strip);
		expect(a.style.flex.replace(/\s+/g, " ")).toMatch(/^(1|1 1 0%?)$/);
		expect(b.style.display).toBe("none");
		expect(a.style.display).not.toBe("none");
		a.removeAttribute(SHU_ATTR.DATA_MAXIMIZED);
		a.dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_MAXIMIZE, { detail: { maximized: false }, bubbles: true, composed: true }));
		await nextFrame(strip);
		expect(a.style.flex).toBe("0 0 32.000%");
		expect(b.style.display).toBe("");
	});
});

describe("where a reader is in a pane", () => {
	const ROWS = "shu:rows";
	/** A part of a pane, scrolled to `at`. */
	const aPart = (at: number) => {
		const part = { row: at };
		return { part, scrolls: { at: () => part.row, put: (row: number) => void (part.row = row) } };
	};
	beforeEach(() => {
		document.body.replaceChildren();
		newPage();
		resetPanePrefs();
		returnedPlaces.set(NO_PLACES);
	});

	it("returns with a pane Back opens again: its width, how far a part of it that arrives later was scrolled, and the focus at its title", async () => {
		const pane = makePane();
		document.body.append(pane);
		await nextFrame(pane);
		pane.setWidth(0.4);
		pane.scrolls(ROWS, aPart(30).scrolls);
		pane.titleControl?.focus();
		const { place } = pane;
		expect(place).toMatchObject({ set: { width: 0.4 }, scrolled: { [ROWS]: 30 }, focused: true });
		pane.remove();
		// The reader closed the pane, which forgets what they had set of it.
		resetPanePrefs();
		returnedPlaces.set({ [paneKeyOf(pane)]: place });
		const again = makePane();
		document.body.append(again);
		await nextFrame(again);
		await nextFrame(again);
		const { part, scrolls } = aPart(0);
		again.scrolls(ROWS, scrolls);
		expect([again.state.width, part.row, again.shadowRoot?.activeElement === again.titleControl]).toEqual([0.4, 30, true]);
	});

	it("returns in a pane that stays, at the control that held the focus, and leaves what the reader set of the pane since", async () => {
		const pane = makePane();
		const control = document.createElement("button");
		pane.append(control);
		const elsewhere = document.createElement("button");
		document.body.append(pane, elsewhere);
		await nextFrame(pane);
		const { part, scrolls } = aPart(30);
		pane.scrolls(ROWS, scrolls);
		control.focus();
		const { place } = pane;
		elsewhere.focus();
		part.row = 7;
		pane.setWidth(0.4);
		returnedPlaces.set({ [paneKeyOf(pane)]: place });
		await nextFrame(pane);
		expect([pane.state.width, part.row, document.activeElement === control]).toEqual([0.4, 30, true]);
	});

	it("returns the focus without activating the pane, since the address states which pane is active", async () => {
		const pane = makePane();
		const activated = vi.fn();
		pane.addEventListener(SHU_EVENT.COLUMN_ACTIVATE, activated);
		document.body.append(pane);
		await nextFrame(pane);
		returnedPlaces.set({ [paneKeyOf(pane)]: { set: {}, scrolled: {}, focused: true } });
		await nextFrame(pane);
		expect(pane.shadowRoot?.activeElement).toBe(pane.titleControl);
		expect(activated).not.toHaveBeenCalled();
	});
});

describe("what a pane renders when it collapses", () => {
	let pane: ShuColumnPane;

	beforeEach(async () => {
		resetPanePrefs();
		pane = makePane("Spined");
		pane.appendChild(document.createElement("div"));
		const spine = document.createElement("span");
		spine.setAttribute("slot", SPINE_SLOT);
		pane.appendChild(spine);
		document.body.appendChild(pane);
		await nextFrame(pane);
	});

	// A slot's `name` is "" for the default slot however it was written, which is what "the default slot" means here.
	const slots = () => Array.from(pane.shadowRoot?.querySelectorAll("slot") ?? []).map((s) => s.name);

	it("renders only the default slot while it is open, so the spine view is not rendered", () => {
		expect(slots(), "one slot, unnamed").toEqual([""]);
	});

	it("renders only the spine slot once collapsed, so the column's main view is not rendered", async () => {
		pane.setMinimized(true);
		await nextFrame(pane);
		expect(slots(), "one slot, the spine's").toEqual([SPINE_SLOT]);
	});

	it("gives the main view back when it expands again", async () => {
		pane.setMinimized(true);
		await nextFrame(pane);
		pane.setMinimized(false);
		await nextFrame(pane);
		expect(slots()).toEqual([""]);
		expect(pane.children.length, "and the spine view stayed put, keeping whatever state it had").toBe(2);
	});

	it("indicates it has a spine, which is what widens the collapsed strip enough to show one", async () => {
		pane.setMinimized(true);
		await nextFrame(pane);
		expect(pane.hasAttribute(SHU_ATTR.HAS_SPINE)).toBe(true);
	});

	it("returns the column's own view, not its spine view, as the child that is the column", () => {
		expect(pane.columnView?.tagName).toBe("DIV");
	});

	it("opens the column when the strip is clicked, since a spine shows what is behind it", async () => {
		pane.setMinimized(true);
		await nextFrame(pane);
		let expanded = 0;
		pane.addEventListener(SHU_EVENT.COLUMN_EXPAND, () => expanded++);
		const spineBox = pane.shadowRoot?.querySelector(".pane-spine") as HTMLElement | null;
		if (!spineBox) throw new Error("a collapsed pane didn't render a spine to click");
		spineBox.click();
		expect(expanded).toBe(1);
	});

	it("opens the column from the strip around its label and its spine", async () => {
		pane.setMinimized(true);
		await nextFrame(pane);
		let expanded = 0;
		pane.addEventListener(SHU_EVENT.COLUMN_EXPAND, () => expanded++);
		pane.click();
		expect(expanded).toBe(1);
	});

	it("leaves a control in the spine its own clicks, so using one doesn't open the column", async () => {
		const button = document.createElement("button");
		(pane.querySelector(`[slot="${SPINE_SLOT}"]`) as HTMLElement).appendChild(button);
		pane.setMinimized(true);
		await nextFrame(pane);
		let expanded = 0;
		pane.addEventListener(SHU_EVENT.COLUMN_EXPAND, () => expanded++);
		button.click();
		expect(expanded, "the button was used, not the strip around it").toBe(0);
	});
});

describe("a column whose spine is a narrow form of itself", () => {
	// Its strip is the column's own control surface, the log's rail is dragged and clicked to move through actuality, so
	// a click there is the reader using it, not asking for the rows back.
	beforeAll(() => {
		if (!customElements.get("shu-self-spine-column"))
			customElements.define(
				"shu-self-spine-column",
				class extends HTMLElement {
					static rendersOwnSpine = true;
				},
			);
	});

	const spined = async () => {
		resetPanePrefs();
		const pane = makePane("Self");
		pane.appendChild(document.createElement("shu-self-spine-column"));
		document.body.appendChild(pane);
		await nextFrame(pane);
		pane.setMinimized(true);
		await nextFrame(pane);
		return pane;
	};

	it("keeps rendering the column, so the part it shows in the strip stays where it is", async () => {
		const pane = await spined();
		const slots = Array.from(pane.shadowRoot?.querySelectorAll("slot") ?? []).map((sl) => sl.name);
		expect(slots, "the default slot, inside the strip, not the spine slot").toEqual([""]);
		expect(pane.hasAttribute(SHU_ATTR.HAS_SPINE), "and the strip is sized for a spine").toBe(true);
	});

	it("marks the column as serving as the strip, which makes it render narrow", async () => {
		const pane = await spined();
		expect(pane.columnView?.hasAttribute(SHU_ATTR.SPINE)).toBe(true);
		pane.setMinimized(false);
		await nextFrame(pane);
		expect(pane.columnView?.hasAttribute(SHU_ATTR.SPINE), "and stops indicating it once there is room again").toBe(false);
	});

	it("does not open the column when its strip is clicked, since that click was for the strip", async () => {
		const pane = await spined();
		let expanded = 0;
		pane.addEventListener(SHU_EVENT.COLUMN_EXPAND, () => expanded++);
		const strip = pane.shadowRoot?.querySelector(".pane-spine") as HTMLElement | null;
		if (!strip) throw new Error("a collapsed pane didn't render a strip to click");
		strip.click();
		expect(expanded, "using the rail must not put the rows back under the reader").toBe(0);
	});

	it("opens from its header, since the header names the column and the spine holds the view's own surface", async () => {
		const pane = await spined();
		let expanded = 0;
		pane.addEventListener(SHU_EVENT.COLUMN_EXPAND, () => expanded++);
		const header = pane.shadowRoot?.querySelector(".pane-header") as HTMLElement | null;
		if (!header) throw new Error("a collapsed pane didn't render a header to click");
		header.click();
		expect(expanded).toBe(1);
	});

	it("is opened again by the control that minimized it, which is the only way back when the strip keeps its clicks", async () => {
		const pane = await spined();
		const minimized: unknown[] = [];
		pane.addEventListener(SHU_EVENT.COLUMN_MINIMIZE, (e) => minimized.push((e as CustomEvent).detail));
		pane.applyTapAction("minimize");
		await nextFrame(pane);
		expect(pane.isCollapsed, "the column is back").toBe(false);
		expect(minimized, "the strip and the address read that the reader ended the minimize").toEqual([{ minimized: false }]);
	});
});

describe("a column that doesn't declare a spine view", () => {
	it("collapses to its rotated label alone, without a spine to render", async () => {
		resetPanePrefs();
		const pane = makePane("Bare");
		pane.appendChild(document.createElement("div"));
		document.body.appendChild(pane);
		await nextFrame(pane);
		pane.setMinimized(true);
		await nextFrame(pane);
		expect(pane.hasAttribute(SHU_ATTR.HAS_SPINE), "a node isn't assigned to the spine slot").toBe(false);
		const assigned = (pane.shadowRoot?.querySelector(`slot[name="${SPINE_SLOT}"]`) as HTMLSlotElement | null)?.assignedNodes() ?? [];
		expect(assigned.length, "so the strip shows only the label").toBe(0);
	});
});

describe("a docked pane", () => {
	let pane: ShuColumnPane;
	let view: ShuElement<typeof EntityColumnSchema>;

	beforeEach(async () => {
		resetPanePrefs();
		pane = makePane("Docked");
		view = new ShuEntityColumn();
		pane.appendChild(view);
		document.body.appendChild(pane);
		await nextFrame(pane);
	});

	const inShadow = (selector: string) => pane.shadowRoot?.querySelector(selector) as HTMLElement | null;
	const press = async (selector: string) => {
		const control = inShadow(selector);
		if (!control) throw new Error(`an element doesn't match ${selector}`);
		control.click();
		await nextFrame(pane);
	};

	it("docks open from position tap action, marks the strip and its view, and returns to the strip from it", async () => {
		const told: boolean[] = [];
		pane.addEventListener(SHU_EVENT.COLUMN_DOCK, (e) => told.push((e as CustomEvent).detail.docked));
		pane.applyTapAction("position");
		await nextFrame(pane);
		expect(pane.docked).toBe(true);
		expect(pane.isCollapsed, "a pane the reader docks opens").toBe(false);
		expect(view.hasAttribute(SHU_ATTR.DOCKED), "its view holds the axis along which it is laid out").toBe(true);
		pane.applyTapAction("position");
		await nextFrame(pane);
		expect(pane.docked).toBe(false);
		expect(view.hasAttribute(SHU_ATTR.DOCKED)).toBe(false);
		expect(told).toEqual([true, false]);
	});

	it("closes to the strip a column collapses to, its header and its spine, and opens from its header", async () => {
		pane.setDocked(true);
		await nextFrame(pane);
		expect(pane.isCollapsed, "a pane docked by an address opens only where it is pinned").toBe(true);
		expect(inShadow(".pane-header + .pane-spine"), "the spine follows the header, as in a column's strip").not.toBeNull();
		await press(".pane-header");
		expect(pane.isCollapsed).toBe(false);
		expect(inShadow(".pane-content"), "open, it shows its view").not.toBeNull();
	});

	it("opens from its strip as its view's controls show and as it maximizes to fill the app, and a drag of its edge ends the maximize", async () => {
		pane.setDocked(true);
		await nextFrame(pane);
		pressTitle(pane, "settings");
		await nextFrame(pane);
		expect(view.hasAttribute(SHU_ATTR.SHOW_CONTROLS)).toBe(true);
		expect(pane.isCollapsed, "the controls show inside the pane, so it opens").toBe(false);
		pane.close();
		await nextFrame(pane);
		pane.applyTapAction("maximize");
		await nextFrame(pane);
		expect(pane.isCollapsed, "maximizing opens it").toBe(false);
		expect(Number.parseFloat(pane.style.height), "and it fills the app").toBe(100);
		inShadow(".resize-handle")?.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, clientY: 500, bubbles: true }));
		await nextFrame(pane);
		expect(pane.hasAttribute(SHU_ATTR.DATA_MAXIMIZED), "a drag of its edge ends the maximize").toBe(false);
	});

	it("requests to expand as a minimized column when its view's controls show", async () => {
		pane.setMinimized(true);
		await nextFrame(pane);
		const asked: Event[] = [];
		pane.addEventListener(SHU_EVENT.COLUMN_EXPAND, (e) => asked.push(e));
		pressTitle(pane, "settings");
		await nextFrame(pane);
		expect(asked).toHaveLength(1);
	});

	it("states its view's settings, which a press on its title reverses", async () => {
		view.applyTapAction("settings");
		await nextFrame(pane);
		expect(pane.hasAttribute(SHU_ATTR.DATA_CONTROLS_ON), "the pane states the view's settings").toBe(true);
		expect(view.isTapActionApplied("settings")).toBe(true);
		pressTitle(pane, "settings");
		await nextFrame(pane);
		expect(view.hasAttribute(SHU_ATTR.SHOW_CONTROLS), "the press hides the settings").toBe(false);
	});

	it("closes from its minimize tap action to its strip without minimizing the column", async () => {
		const minimized: unknown[] = [];
		pane.addEventListener(SHU_EVENT.COLUMN_MINIMIZE, (e) => minimized.push(e));
		pane.setDocked(true, true);
		await nextFrame(pane);
		pane.applyTapAction("minimize");
		await nextFrame(pane);
		expect(pane.isCollapsed).toBe(true);
		expect(pane.hasAttribute(SHU_ATTR.DATA_MINIMIZED), "the column's remembered minimize is untouched").toBe(false);
		expect(minimized, "and the address doesn't receive a minimize").toHaveLength(0);
	});

	it("doesn't request to be the active pane when its view doesn't take activation", () => {
		class ActingView extends HTMLElement {
			static activates = false;
		}
		if (!customElements.get("acting-pane-view")) customElements.define("acting-pane-view", ActingView);
		const asked: Event[] = [];
		const acting = makePane("Acting");
		acting.appendChild(document.createElement("acting-pane-view"));
		document.body.appendChild(acting);
		acting.addEventListener(SHU_EVENT.COLUMN_ACTIVATE, (e) => asked.push(e));
		for (const type of ["pointerdown", "pointerup"]) acting.dispatchEvent(new PointerEvent(type, { bubbles: true }));
		expect(asked).toHaveLength(0);
	});

	it("requests to be the active pane at the release of a press that began in it, so the columns don't move under the press", () => {
		const asked: Event[] = [];
		const other = makePane("Other");
		document.body.appendChild(other);
		other.addEventListener(SHU_EVENT.COLUMN_ACTIVATE, (e) => asked.push(e));
		other.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
		expect(asked, "a release without a press in the pane").toHaveLength(0);
		other.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		other.dispatchEvent(new FocusEvent("focus"));
		expect(asked, "the press alone, and the focus it gives").toHaveLength(0);
		other.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
		expect(asked).toHaveLength(1);
		other.setActive(false);
		other.dispatchEvent(new FocusEvent("focus"));
		expect(asked, "a focus the keyboard moves").toHaveLength(2);
	});

	it("activates at a keyboard focus after a press that ended outside it or that the browser cancelled", () => {
		const asked: Event[] = [];
		const pane = makePane("Left");
		document.body.appendChild(pane);
		pane.addEventListener(SHU_EVENT.COLUMN_ACTIVATE, (e) => asked.push(e));
		for (const end of ["pointerup", "pointercancel"]) {
			pane.setActive(false);
			pane.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
			document.body.dispatchEvent(new PointerEvent(end, { bubbles: true }));
			pane.dispatchEvent(new FocusEvent("focus"));
		}
		expect(asked, "each focus after a press ended elsewhere").toHaveLength(2);
	});

	const LEFT = { nothing: {}, pinned: { pinned: true }, closed: { dockOpen: false }, opened: { dockOpen: true }, "pinned, closed": { pinned: true, dockOpen: false } };
	it.each(
		Object.entries(LEFT).flatMap(([left, fields]) =>
			(["the page opens it", "an address that names its content", "a return to the address"] as const).map((arrival) => [left, arrival, fields] as const),
		),
	)("stands as the reader left it, %s, as %s", async (_, arrival, fields: { pinned?: boolean; dockOpen?: boolean }) => {
		storeFields(SHU_TAG.COLUMN_PANE, "Left", fields);
		const left = makePane("Left");
		left.setDocked(true);
		document.body.appendChild(left);
		if (arrival === "a return to the address") returnedPlaces.set({ [paneKeyOf(left)]: { set: fields, scrolled: {}, focused: false } });
		onTestFinished(() => returnedPlaces.set(NO_PLACES));
		if (arrival !== "the page opens it") left.openAtArrival();
		await nextFrame(left);
		const stood = fields.dockOpen ?? fields.pinned ?? false;
		// A link to what the pane shows opens it, and a reload of the page where the reader had closed it doesn't.
		const opens = arrival === "the page opens it" ? stood : arrival === "a return to the address" ? fields.dockOpen !== false : true;
		expect(!left.isCollapsed).toBe(opens);
	});

	it.each([
		["a click elsewhere", () => document.body.click()],
		["its control", () => pane.applyTapAction("minimize")],
	])("keeps what %s closed, for the page that opens next", async (_, closes) => {
		pane.setDocked(true, true);
		await nextFrame(pane);
		closes();
		await nextFrame(pane);
		expect([pane.isCollapsed, pane.captureSceneState().dockOpen]).toEqual([true, false]);
		pane.open();
		expect(pane.captureSceneState().dockOpen).toBe(true);
	});

	it("opens where it was pinned when it is docked before it attaches, as the page's pane is at a reload", async () => {
		storeFields(SHU_TAG.COLUMN_PANE, "Pinned", { pinned: true });
		const pinned = makePane("Pinned");
		pinned.setDocked(true);
		document.body.appendChild(pinned);
		await nextFrame(pinned);
		expect(pinned.isCollapsed).toBe(false);
	});
});
