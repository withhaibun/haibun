// @vitest-environment jsdom
/**
 * The page strip's corners, held apart from the strip: one popover open at a time, how each corner's popover closes, what
 * the access indicator reports a reader holds and what awaits them, and the status on the strip. jsdom doesn't have a top layer, so
 * the popover's show and hide are stated by each case.
 */
import { pageConcern, SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { arriveAt, newPage, nextTask, setupShuTest, stepsShown } from "../../test/setup.js";
import { html, render } from "lit";
import { declareRegistry, declareSpec } from "../../test/catalog-fixture.js";
import { EmptyStateSchema, findTapTarget, ShuElement } from "./shu-element.js";
import { selectWindow } from "../controllers/page-window-controller.js";
import { PHRASE } from "../../domains/guide.js";
import { Access, AccessQuery } from "@haibun/core/lib/domains/access-levels.js";
import { RPC_METHOD, SHU_ATTR, SHU_EVENT, SHU_TAG, type TTapAction } from "../../domains/elements.js";
import { PageStripCorners, CORNERS, timeOffsetDescription, timeOffsetLabel, timeOffsetName } from "./page-strip-corners.js";
import { getPageTapAction, TAP_ACTION_EVENT } from "../controllers/tap-action-controller.js";
import { aControllerHost, ControllerHostFake } from "./controller-host.test-fake.js";
import { HOLDINGS_READ } from "./shu-permissions.js";
import { ActionSchema, type TAction } from "@haibun/core/lib/domains/actions.js";
import { OfferedStep } from "../controllers/pane-access-controller.js";
import { heldOf, HOLDINGS_STEP, holdingsShown } from "../../test/holdings-fixture.js";
import { ACCESS_OPENS_SAID, accessLabel, holdingsSaid } from "../derivations/holding-said.js";
import { pageHolding } from "../controllers/authority-controller.test-fake.js";
import { activePane, pageDrawer } from "../controllers/page-cell-controller.js";
import { PAGE_DRAWER } from "../domains/settings.js";
import { ShuColumnPane } from "./shu-column-pane.js";
import { ShuActionsBar } from "./shu-actions-bar.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { pageClipboard } from "../browser/root.js";
import { ViewDrawerController } from "../controllers/view-drawer-controller.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** The corner used beside the view, which only its own control closes; every other corner is a picker. */
const PANEL = "playback";

type TCornersPage = { host: ControllerHostFake; corners: PageStripCorners; popover: HTMLElement & { shown: boolean } };
const connected: PageStripCorners[] = [];
let paneNumber = 0;

beforeEach(() => {
	newPage();
	// The drawer renders in the popover beside the permissions extensions, which the catalog names once actuality's steps are read.
	declareSpec({ types: [] });
	arriveAt("");
});
afterEach(() => {
	for (const corners of connected.splice(0)) corners.hostDisconnected();
	pageDrawer.set(null);
	getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.CLEAR });
	vi.restoreAllMocks();
});

function aCornersPage(): TCornersPage {
	pageHolding();
	const host = aControllerHost();
	const popover = Object.assign(document.createElement("div"), { className: "corner-popover", shown: false });
	host.append(popover);
	popover.showPopover = vi.fn(() => {
		popover.shown = true;
	});
	popover.hidePopover = vi.fn(() => {
		popover.shown = false;
	});
	popover.matches = ((selector: string) => selector === ":popover-open" && popover.shown) as typeof popover.matches;
	const corners = new PageStripCorners(host, {
		anchorTop: () => host.getBoundingClientRect().top,
		pane: (key) => Array.from(document.querySelectorAll<ShuColumnPane>(SHU_TAG.COLUMN_PANE)).find((pane) => pane.dataset.columnKey === key) ?? null,
	});
	corners.hostConnected();
	connected.push(corners);
	return { host, corners, popover };
}

function aPane(): ShuColumnPane {
	const pane = new ShuColumnPane();
	pane.dataset.columnKey = `pane-${paneNumber++}`;
	return document.body.appendChild(pane);
}

function openColumnActions(pane: ShuColumnPane): void {
	const trigger = pane.renderRoot.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["pane-actions"]));
	if (trigger === null) throw new Error("the pane has no column actions control");
	trigger.click();
}

/** Render the strip's corner controls and status into the host, as the strip composes them. */
function renderControls({ host, corners }: TCornersPage): void {
	render([corners.statusTemplate(), corners.controlsTemplate()], host);
}

/** Open the drawer of tap actions from its control on the strip, and render the drawer apart from the host's popover. */
function openTapActions(page: TCornersPage): HTMLElement {
	renderControls(page);
	page.host.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["tap-actions-drawer"]))?.click();
	const drawer = document.createElement("div");
	render(page.corners.popoverTemplate(), drawer);
	return drawer;
}

const control = (host: HTMLElement, target: string) => host.querySelector<HTMLElement>(targetSelector(target)) as HTMLElement;

/** Press a control inside the strip that toggles the corner, as the strip's own controls do. */
function pressCorner({ host, corners }: TCornersPage, corner: (typeof CORNERS)[number]): void {
	const button = document.createElement("button");
	button.addEventListener("click", corners.toggle(corner));
	host.append(button);
	button.click();
	button.remove();
}

describe("the page strip's corners", () => {
	it("updates a view's settings in the shared drawer and clears its state on Escape or another corner", async () => {
		const page = aCornersPage();
		const owner = document.body.appendChild(new ControllerHostFake());
		let shown = false;
		let value = "first";
		const settings = new ViewDrawerController(owner, {
			concern: pageConcern("question-settings"),
			title: "Settings",
			shown: () => shown,
			setShown: (next) => {
				shown = next;
			},
			content: () => html`<input .value=${value}>`,
		});
		const trigger = owner.appendChild(document.createElement("button"));
		trigger.dataset.concern = SHU_CONCERNS["question-settings"];
		settings.toggle();
		settings.hostUpdated();
		await nextTask();
		expect(page.corners.openCorner).toBe(PAGE_DRAWER.VIEW_SETTINGS);
		const drawer = document.createElement("div");
		render(page.corners.popoverTemplate(), drawer);
		expect(drawer.querySelector("input")?.value).toBe("first");
		value = "second";
		settings.hostUpdated();
		render(page.corners.popoverTemplate(), drawer);
		expect(drawer.querySelector("input")?.value).toBe("second");
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(shown).toBe(false);
		expect(page.corners.openCorner).toBeNull();
		settings.toggle();
		settings.hostUpdated();
		pressCorner(page, PAGE_DRAWER.SETTINGS);
		expect(shown).toBe(false);
		settings.hostUpdated();
		expect(page.corners.openCorner).toBe(PAGE_DRAWER.SETTINGS);
	});

	it("closes the previous view's settings and dismisses a disconnected owner", () => {
		const page = aCornersPage();
		const view = () => {
			const owner = document.body.appendChild(new ControllerHostFake());
			let shown = true;
			const setShown = vi.fn((next: boolean) => {
				shown = next;
			});
			const settings = new ViewDrawerController(owner, {
				concern: pageConcern("question-settings"),
				title: "Settings",
				shown: () => shown,
				setShown,
				content: () => html`<p>settings</p>`,
			});
			const trigger = owner.appendChild(document.createElement("button"));
			trigger.dataset.concern = SHU_CONCERNS["question-settings"];
			return { owner, settings, setShown, shown: () => shown };
		};
		const first = view();
		const second = view();
		first.settings.hostUpdated();
		second.settings.hostUpdated();
		expect(first.shown()).toBe(false);
		expect(second.shown()).toBe(true);
		first.settings.hostUpdated();
		expect(page.corners.openCorner).toBe(PAGE_DRAWER.VIEW_SETTINGS);
		second.owner.remove();
		second.settings.hostDisconnected();
		expect(page.corners.openCorner).toBeNull();
		expect(second.shown()).toBe(false);
		expect(second.setShown).toHaveBeenCalledOnce();
	});

	it("doesn't open a drawer after it was closed before rendering finished", async () => {
		const page = aCornersPage();
		openTapActions(page);
		page.corners.close();
		await nextTask();
		expect(page.popover.showPopover).not.toHaveBeenCalled();
		expect(page.corners.openCorner).toBeNull();
	});

	it("applies column actions directly to the active pane and keeps the shared drawer current", async () => {
		const page = aCornersPage();
		const first = aPane();
		first.setActive(true);
		const second = aPane();
		await Promise.all([first.updateComplete, second.updateComplete]);
		first.renderRoot.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["pane-actions"]))?.click();
		page.corners.hostUpdated();
		await first.updateComplete;
		expect(page.corners.openCorner).toBe(PAGE_DRAWER.COLUMN_ACTIONS);
		const drawer = document.createElement("div");
		render(page.corners.popoverTemplate(), drawer);
		const pin = () => drawer.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["tap-action-pin"]));
		expect(drawer.querySelector(targetSelector(SHU_TARGETS["tap-action-settings"]))).toBeNull();
		expect([pin()?.title, pin()?.getAttribute("aria-label")], "the event a press sends, apart from the control's name").toEqual([`Pin (${SHU_EVENT.STATE_CHANGE})`, "Pin"]);
		pin()?.click();
		expect(first.state.pinned).toBe(true);
		expect(second.state.pinned).toBe(false);
		expect(getPageTapAction().state.get().primed).toBeNull();
		expect(page.corners.openCorner).toBeNull();
		openColumnActions(first);
		render(page.corners.popoverTemplate(), drawer);
		expect(pin()?.getAttribute("aria-label")).toBe("Undo Pin");
		expect(pin()?.getAttribute("aria-pressed")).toBe("true");
		pin()?.click();
		expect(first.state.pinned).toBe(false);
		openColumnActions(first);
		second.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }));
		expect(page.corners.openCorner, "a press elsewhere closes the menu, a press on a pane included").toBeNull();
		first.setActive(false);
		second.setActive(true);
		await Promise.all([first.updateComplete, second.updateComplete]);
		openColumnActions(second);
		page.corners.hostUpdated();
		await second.updateComplete;
		render(page.corners.popoverTemplate(), drawer);
		expect(page.corners.openCorner).toBe(PAGE_DRAWER.COLUMN_ACTIONS);
		expect(pin()?.getAttribute("aria-pressed")).toBe("false");
		pin()?.click();
		expect(second.state.pinned).toBe(true);
		const trigger = second.renderRoot.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["pane-actions"]));
		trigger?.click();
		expect(page.corners.openCorner).toBe(PAGE_DRAWER.COLUMN_ACTIONS);
		trigger?.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }));
		expect(page.corners.openCorner).toBe(PAGE_DRAWER.COLUMN_ACTIONS);
		trigger?.click();
		expect(page.corners.openCorner).toBeNull();
		expect(page.popover.matches(":popover-open")).toBe(false);
	});

	it("targets the actions bar without changing the active pane, and switches and dismisses its drawer", async () => {
		const page = aCornersPage();
		const record = aPane();
		const bar = aPane();
		bar.appendChild(new ShuActionsBar());
		record.setActive(true);
		activePane.set(record.dataset.columnKey ?? null);
		const barAct = vi.fn();
		const offer = (name: string, act: () => void = () => undefined) => ({
			concern: pageConcern("record-step", name),
			label: name,
			title: name,
			asks: "act" as const,
			offered: new OfferedStep(name, true, undefined, () => undefined),
			act,
		});
		vi.spyOn(record, "columnActions").mockReturnValue([offer("record-action")]);
		vi.spyOn(bar, "columnActions").mockReturnValue([offer("bar-action", barAct)]);
		await Promise.all([record.updateComplete, bar.updateComplete]);
		const trigger = (pane: ShuColumnPane) => pane.renderRoot.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["pane-actions"]));
		openColumnActions(record);
		await Promise.all([record.updateComplete, bar.updateComplete]);
		expect([trigger(record)?.getAttribute("aria-expanded"), trigger(bar)?.getAttribute("aria-expanded")]).toEqual(["true", "false"]);
		const drawer = document.createElement("div");
		render(page.corners.popoverTemplate(), drawer);
		openColumnActions(bar);
		drawer.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["tap-action-pin"]))?.click();
		expect([record.state.pinned, bar.state.pinned, page.corners.openCorner]).toEqual([false, false, null]);
		openColumnActions(bar);
		page.corners.hostUpdated();
		await Promise.all([record.updateComplete, bar.updateComplete]);
		expect([trigger(record)?.getAttribute("aria-expanded"), trigger(bar)?.getAttribute("aria-expanded")]).toEqual(["false", "true"]);
		render(page.corners.popoverTemplate(), drawer);
		expect(drawer.querySelector(targetSelector(SHU_TARGETS["record-step"]("bar-action")))).not.toBeNull();
		expect(drawer.querySelector(targetSelector(SHU_TARGETS["record-step"]("record-action")))).toBeNull();
		drawer.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["tap-action-pin"]))?.click();
		expect([bar.state.pinned, record.state.pinned, record.state.active, bar.state.active, activePane.get()]).toEqual([true, false, true, false, record.dataset.columnKey]);
		openColumnActions(bar);
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		await bar.updateComplete;
		expect([page.corners.openCorner, trigger(bar)?.getAttribute("aria-expanded")]).toEqual([null, "false"]);
		openColumnActions(bar);
		render(page.corners.popoverTemplate(), drawer);
		bar.remove();
		drawer.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["record-step"]("bar-action")))?.click();
		expect(barAct).not.toHaveBeenCalled();
		expect(page.corners.openCorner).toBeNull();
		openColumnActions(record);
		record.setActive(false);
		page.corners.hostUpdated();
		expect(page.corners.openCorner).toBeNull();
	});

	it("lists the steps the active column's view offers as acts and reads, and closes before a press runs one", async () => {
		const page = aCornersPage();
		const pane = aPane();
		const view = pane.appendChild(new ShuEntityColumn());
		const pressed: string[] = [];
		const offer = (name: string, asks: "act" | "read", lacks?: TAction) => ({
			concern: pageConcern("record-step", name),
			label: name,
			title: name,
			asks,
			offered: new OfferedStep(name, true, lacks, () => undefined),
			act: () => void pressed.push(name),
		});
		vi.spyOn(view, "columnActions").mockReturnValue([offer("reply", "act"), offer("audit", "read", ActionSchema.parse("Permits:audit"))]);
		pane.setActive(true);
		await pane.updateComplete;
		openColumnActions(pane);
		const drawer = document.createElement("div");
		render(page.corners.popoverTemplate(), drawer);
		const groups = Array.from(drawer.querySelectorAll("fieldset"), (f) => [
			f.querySelector("legend")?.textContent,
			Array.from(f.querySelectorAll("button"), (b) => b.dataset.concernKey),
		]);
		expect(groups).toEqual([
			["Acts", ["reply"]],
			["Reads", ["audit"]],
		]);
		const audit = drawer.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["record-step"]("audit")));
		expect(audit?.disabled, "a locked read stays pressable, for the site to state what it needs").toBe(false);
		expect(audit?.textContent).toContain(SYMBOLS.locked.glyph);
		drawer.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["record-step"]("reply")))?.click();
		expect(page.corners.openCorner).toBeNull();
		expect(pressed).toEqual(["reply"]);
	});

	it("shows the tap-action drawer with its control glyph", () => {
		const page = aCornersPage();
		renderControls(page);
		expect(page.host.querySelector(targetSelector(SHU_TARGETS["tap-actions-drawer"]))?.textContent.trim()).toBe(SHU_SYMBOLS.tapActions.glyph);
	});

	it("opens column actions just below the control a pointer pressed at the point pressed, left of it or above the control where the menu doesn't fit", async () => {
		const page = aCornersPage();
		const pane = aPane();
		pane.setActive(true);
		await pane.updateComplete;
		const trigger = control(pane.renderRoot as unknown as HTMLElement, SHU_TARGETS["pane-actions"]);
		Object.defineProperty(page.popover, "getBoundingClientRect", { configurable: true, value: () => ({ width: 200, height: 120, top: 0, bottom: 120, left: 0, right: 200 }) });
		const { innerWidth: w, innerHeight: h } = window;
		const placedAt = async (x: number, y: number) => {
			page.popover.removeAttribute("style");
			Object.defineProperty(trigger, "getBoundingClientRect", {
				configurable: true,
				value: () => ({ top: y - 10, bottom: y + 10, left: x - 10, right: x + 10, width: 20, height: 20 }),
			});
			trigger.dispatchEvent(new MouseEvent("pointerdown", { clientX: x, clientY: y, bubbles: true, composed: true }));
			trigger.click();
			page.corners.hostUpdated();
			await nextTask();
			const { top, bottom, left } = page.popover.style;
			page.corners.close();
			return { top, bottom, left };
		};
		expect(await placedAt(20, 30)).toEqual({ top: "44px", bottom: "", left: "20px" });
		expect(await placedAt(w - 20, 30)).toEqual({ top: "44px", bottom: "", left: `${w - 220}px` });
		expect(await placedAt(20, h - 30)).toEqual({ top: "", bottom: "44px", left: "20px" });
		expect(await placedAt(w - 20, h - 30)).toEqual({ top: "", bottom: "44px", left: `${w - 220}px` });
	});

	it("places a strip control's drawer again as the strip takes another width, so a window that narrows keeps the drawer whole", async () => {
		const resizes: Array<() => void> = [];
		vi.stubGlobal(
			"ResizeObserver",
			class {
				constructor(resize: () => void) {
					resizes.push(resize);
				}
				observe = (): undefined => undefined;
				disconnect = (): undefined => undefined;
			},
		);
		const page = aCornersPage();
		Object.defineProperty(page.popover, "getBoundingClientRect", { configurable: true, value: () => ({ width: 320, height: 200 }) });
		renderControls(page);
		const trigger = control(page.host, SHU_TARGETS["access-indicator"]);
		const standsAt = (right: number): HTMLElement =>
			Object.defineProperty(trigger, "getBoundingClientRect", { configurable: true, value: () => ({ left: right - 40, right, top: 0, bottom: 24 }) });
		standsAt(window.innerWidth - 70);
		trigger.click();
		page.corners.hostUpdated();
		await nextTask();
		expect(page.popover.style.right).toBe("70px");
		vi.stubGlobal("innerWidth", 390);
		standsAt(390 - 100);
		for (const resize of resizes) resize();
		expect(page.popover.style.right, "the drawer's left edge stays in the window").toBe("66px");
	});

	it("opens column actions without a pointer press beside the active title bar control, below it or above when space is short", async () => {
		const resizes: Array<() => void> = [];
		vi.stubGlobal(
			"ResizeObserver",
			class {
				constructor(resize: () => void) {
					resizes.push(resize);
				}
				observe = (): undefined => undefined;
				disconnect = (): undefined => undefined;
			},
		);
		const page = aCornersPage();
		const pane = aPane();
		pane.setActive(true);
		await pane.updateComplete;
		const trigger = pane.renderRoot.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["pane-actions"]));
		if (!trigger) throw new Error("the active pane doesn't render its title bar actions control");
		Object.defineProperty(page.popover, "getBoundingClientRect", { configurable: true, value: () => ({ width: 200, height: 120, top: 0, bottom: 120, left: 0, right: 200 }) });
		let rect = { top: 0, bottom: 24, left: 30, right: 54, width: 24, height: 24, x: 30, y: 0 };
		const openAt = async (top: number) => {
			rect = { top, bottom: top + 24, left: 30, right: 54, width: 24, height: 24, x: 30, y: top };
			Object.defineProperty(trigger, "getBoundingClientRect", { configurable: true, value: () => rect });
			// The line that holds the control is as tall as the control until a case states otherwise.
			Object.defineProperty(trigger.parentElement, "getBoundingClientRect", { configurable: true, value: () => rect });
			trigger.click();
			page.corners.hostUpdated();
			await nextTask();
		};

		await openAt(100);
		expect(page.popover.style.top).toBe("128px");
		expect(page.popover.style.left).toBe("30px");
		page.corners.close();
		await openAt(window.innerHeight - 60);
		expect(page.popover.style.bottom, "above its control the drawer is placed by its bottom, so it grows upward").toBe("64px");
		const line = trigger.parentElement;
		if (line === null) throw new Error("the column actions control stands in no line");
		rect = { ...rect, top: window.innerHeight - 90, y: window.innerHeight - 90, bottom: window.innerHeight - 36, height: 54 };
		for (const resize of resizes) resize();
		expect(page.popover.style.bottom, "a line that grows moves the drawer, which stays clear of it").toBe("94px");
		expect(page.popover.style.left).toBe("30px");
	});

	it("delegates column settings to its view and copies the view instead of the container", async () => {
		const page = aCornersPage();
		const pane = aPane();
		const view = pane.appendChild(new ShuEntityColumn());
		view.setAttribute(SHU_ATTR.DATA_COPY, "subject");
		const text = vi.spyOn(view, "copyOf").mockReturnValue("active column text");
		pane.setActive(true);
		await Promise.all([pane.updateComplete, view.updateComplete]);
		openColumnActions(pane);
		const drawer = document.createElement("div");
		render(page.corners.popoverTemplate(), drawer);
		drawer.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["tap-action-settings"]))?.click();
		expect(view.isTapActionApplied("settings")).toBe(true);
		expect(page.corners.openCorner).not.toBe(PAGE_DRAWER.COLUMN_ACTIONS);
		await pane.updateComplete;
		const undoSettings = pane.renderRoot.querySelector<HTMLButtonElement>(".pane-header button[data-tap-undo='settings']");
		expect(undoSettings).not.toBeNull();
		undoSettings?.click();
		expect(view.isTapActionApplied("settings")).toBe(false);
		openColumnActions(pane);
		const update = vi.spyOn(page.host, "requestUpdate");
		pane.applyTapAction("pin");
		expect(update).toHaveBeenCalled();
		render(page.corners.popoverTemplate(), drawer);
		const copy = vi.spyOn(pageClipboard(), "copy").mockResolvedValue(true);
		drawer.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["tap-action-copy"]))?.click();
		expect(text).toHaveBeenCalledWith("subject");
		await vi.waitFor(() => expect(copy).toHaveBeenCalledWith({ text: "active column text" }));
		expect(pane.acceptsTapAction("copy")).toBe(false);
		expect(getPageTapAction().state.get().primed).toBeNull();
		await vi.waitFor(() => expect(getPageTapAction().state.get().copied).toBe("copied"));
	});

	it("offers copy, graph, inspect and settings where the pane's view or the pane supports each, and applies it to the one a press on the pane's title reaches", async () => {
		declareSpec({ types: ["Email"] });
		class PlainView extends ShuElement<typeof EmptyStateSchema> {
			constructor() {
				super(EmptyStateSchema);
			}
			summarizeForContext() {
				return { "@id": "view:plain", name: "plain" };
			}
			override render() {
				return html``;
			}
		}
		class RecordView extends PlainView {
			override presents() {
				return [{ label: "Email", id: "m1" }];
			}
		}
		customElements.define("shu-plain-view-probe", PlainView);
		customElements.define("shu-record-view-probe", RecordView);
		const page = aCornersPage();
		const actions = ["copy", "graph", "inspect", "settings"] as const;
		for (const [view, offered] of [
			[new PlainView(), { copy: "view", graph: null, inspect: "pane", settings: null }],
			[new RecordView(), { copy: "view", graph: "view", inspect: "pane", settings: null }],
			[new ShuEntityColumn(), { copy: "view", graph: null, inspect: "pane", settings: "view" }],
		] as const) {
			const pane = aPane();
			pane.append(view);
			pane.setActive(true);
			await Promise.all([pane.updateComplete, view.updateComplete]);
			openColumnActions(pane);
			const drawer = document.createElement("div");
			render(page.corners.popoverTemplate(), drawer);
			const reached = (action: TTapAction) => ({ [view.localName]: "view", [pane.localName]: "pane" })[findTapTarget([pane], action)?.localName ?? ""] ?? null;
			expect(Object.fromEntries(actions.map((action) => [action, reached(action)]))).toEqual(offered);
			expect(actions.filter((action) => drawer.querySelector(targetSelector(SHU_TARGETS[`tap-action-${action}`])) !== null)).toEqual(
				actions.filter((action) => offered[action] !== null),
			);
			page.corners.close();
		}
	});

	it("open one popover at a time above the strip, and close the corner open when its control is pressed again", async () => {
		const page = aCornersPage();
		renderControls(page);
		control(page.host, SHU_TARGETS["page-settings"]).click();
		await nextTask();
		expect(page.corners.openCorner).toBe("settings");
		expect(page.popover.showPopover).toHaveBeenCalledTimes(1);
		control(page.host, SHU_TARGETS["access-indicator"]).click();
		await nextTask();
		expect(page.corners.openCorner, "opening another corner replaces it").toBe("access");
		control(page.host, SHU_TARGETS["access-indicator"]).click();
		expect(page.corners.openCorner).toBeNull();
		expect(page.popover.hidePopover).toHaveBeenCalledTimes(1);
	});

	it("close a picker on a press elsewhere, leave the playback panel open, and don't close a popover on a press inside the strip", async () => {
		const press = (at: EventTarget) => at.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }));
		const page = aCornersPage();
		renderControls(page);
		for (const corner of CORNERS) {
			pressCorner(page, corner);
			await nextTask();
			press(page.host);
			expect(page.corners.openCorner, `${corner}: a press inside the strip`).toBe(corner);
			press(document.body);
			expect(page.corners.openCorner, `${corner}: a press elsewhere`).toBe(corner === PANEL ? corner : null);
			page.corners.close();
		}
	});

	it.each([
		["visitor", AccessQuery.all, PHRASE.visitor.said],
		["person", AccessQuery.all, PHRASE.person.said],
		["browserKey", Access.unrestricted, `${PHRASE.browserKey.said} · ${Access.unrestricted}`],
	] as const)("labels the access indicator of a %s at the level %s by who the page is taken for, with a level that filters", (kind, level, label) => {
		expect(accessLabel({ kind, reads: [], unread: [], everyStep: false }, level)).toBe(label);
	});

	it("shows the level until the page's authority is read, and states the counts of what the page holds and what the panel is for in its title", () => {
		const page = aCornersPage();
		const access = () => control(page.host, SHU_TARGETS["access-indicator"]);
		renderControls(page);
		expect(access().title, "a page that didn't read what it holds states no count").not.toContain("Available:");
		const held = holdingsShown({ identity: [heldOf("principal-individual", "Principal", ["did:example:a"], 7)] });
		page.host.dispatchEvent(new CustomEvent(HOLDINGS_READ, { detail: held }));
		renderControls(page);
		expect(access().textContent.trim()).toBe("all");
		expect(access().title).toContain(`Available: ${holdingsSaid(held)}.`);
		expect(holdingsSaid(held)).toBe("7 identities, 0 permissions, 0 credentials, 0 records, 0 open items, 0 to check");
		expect(access().title).toContain(ACCESS_OPENS_SAID);
	});

	it.each([
		["a pointer", "pointermove", "pointerleave"],
		["the focus", "focusin", "focusout"],
	])("reads what the page holds as %s first reaches the indicator, and not before, and states it in the indicator's title", async (_by, reaches, leaves) => {
		const held = holdingsShown({ fact: [heldOf("fact", "SeqPath", ["0.1"])] });
		const calls: string[] = [];
		const handle = setupShuTest();
		handle.answers((method) => {
			calls.push(method);
			return held;
		});
		declareRegistry(stepsShown([HOLDINGS_STEP]));
		const page = aCornersPage();
		const access = () => {
			renderControls(page);
			return control(page.host, SHU_TARGETS["access-indicator"]);
		};
		expect(access().title).not.toContain("Available:");
		await nextTask();
		expect(calls, "a page that nobody asks makes no read of what it holds").toEqual([]);
		access().dispatchEvent(new Event(reaches, { bubbles: true }));
		await vi.waitFor(() => expect(access().title).toContain(`Available: ${holdingsSaid(held)}.`));
		access().dispatchEvent(new Event(leaves));
		access().dispatchEvent(new Event(reaches, { bubbles: true }));
		await nextTask();
		expect(calls).toEqual([RPC_METHOD.SHOW_HOLDINGS]);
	});

	it("show the status on the strip while there is one", () => {
		const page = aCornersPage();
		renderControls(page);
		expect(control(page.host, SHU_TARGETS.status).style.display).toBe("none");
		page.corners.setStatus("the server did not respond");
		renderControls(page);
		expect(control(page.host, SHU_TARGETS.status).style.display).toBe("");
		expect(control(page.host, SHU_TARGETS.status).textContent).toBe("the server did not respond");
	});

	it("name the tap-action event and its pane effect in each tooltip of the drawer", async () => {
		const page = aCornersPage();
		const drawer = openTapActions(page);
		await nextTask();
		const effects: Array<[string, string]> = [
			[SHU_TARGETS["tap-action-close"], `Close (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.COLUMN_CLOSE})`],
			[SHU_TARGETS["tap-action-minimize"], `Minimize (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.COLUMN_MINIMIZE})`],
			[SHU_TARGETS["tap-action-maximize"], `Maximize (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.COLUMN_MAXIMIZE})`],
			[SHU_TARGETS["tap-action-settings"], `Settings (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.STATE_CHANGE})`],
			[SHU_TARGETS["tap-action-pin"], `Pin (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.STATE_CHANGE})`],
			[SHU_TARGETS["tap-action-position"], `Position (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.COLUMN_DOCK})`],
			[SHU_TARGETS["tap-action-copy"], `Copy (${TAP_ACTION_EVENT.TOGGLE} → ${TAP_ACTION_EVENT.COPIED})`],
			[SHU_TARGETS["tap-action-jsonld"], `${SHU_SYMBOLS.jsonld.label} (${TAP_ACTION_EVENT.TOGGLE} → ${TAP_ACTION_EVENT.COPIED})`],
		];
		for (const [target, title] of effects) expect(drawer.querySelector<HTMLButtonElement>(targetSelector(target))?.title).toBe(title);
	});

	it("hold the tap actions in a drawer, which closes as one is chosen, and let the primed action go from the strip", async () => {
		const page = aCornersPage();
		expect(page.host.querySelector(targetSelector(SHU_TARGETS["tap-action-close"])), "the strip doesn't show the actions themselves").toBeNull();
		const drawer = openTapActions(page);
		await nextTask();
		expect(page.corners.openCorner).toBe("tapActions");
		drawer.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["tap-action-close"]))?.click();
		expect(page.corners.openCorner, "choosing an action closes the drawer").toBeNull();
		expect(getPageTapAction().state.get().primed).toBe("close");
		renderControls(page);
		expect(page.host.querySelector(targetSelector(SHU_TARGETS["tap-action-notice"]))?.textContent).toContain("Close");
		page.host.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["tap-action-cancel"]))?.click();
		expect(getPageTapAction().state.get().primed).toBeNull();
		renderControls(page);
		expect(page.host.querySelector(targetSelector(SHU_TARGETS["tap-action-cancel"])), "the cancel shows only while an action is primed").toBeNull();
	});

	it("close the drawer on Escape", async () => {
		const page = aCornersPage();
		openTapActions(page);
		await nextTask();
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(page.corners.openCorner).toBeNull();
	});

	it("returns focus to the drawer control after Escape without changing focus on a press elsewhere", async () => {
		const page = aCornersPage();
		openTapActions(page);
		await nextTask();
		const action = page.popover.appendChild(document.createElement("button"));
		action.focus();
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(document.activeElement).toBe(page.host.querySelector(targetSelector(SHU_TARGETS["tap-actions-drawer"])));
		page.host.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["tap-actions-drawer"]))?.click();
		await nextTask();
		const elsewhere = document.body.appendChild(document.createElement("input"));
		elsewhere.focus();
		elsewhere.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		expect(page.corners.openCorner).toBeNull();
		expect(document.activeElement).toBe(elsewhere);
	});

	it("fits the available height above the dock and keeps both horizontal edges inside the viewport", async () => {
		const page = aCornersPage();
		vi.spyOn(page.host, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 40, 100, 24));
		renderControls(page);
		const trigger = page.host.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["tap-actions-drawer"]));
		expect(trigger).not.toBeNull();
		if (trigger === null) throw new Error("the page strip didn't render its tap-actions control");
		const bounds = vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(new DOMRect(window.innerWidth - 24, 40, 24, 24));
		trigger.click();
		await nextTask();
		expect(page.popover.style.maxHeight).toBe("36px");
		expect(page.popover.style.bottom).toBe(`${window.innerHeight - 36}px`);
		expect(page.popover.style.right).toBe("4px");
		page.corners.close();
		bounds.mockReturnValue(new DOMRect(-24, 40, 24, 24));
		vi.spyOn(page.popover, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 24));
		trigger.click();
		await nextTask();
		expect(page.popover.style.right).toBe(`${window.innerWidth - 200 - 4}px`);
	});
});

describe("the page's window of time on the log corner", () => {
	it("is the corner's label and its name in full where the route states one, and the corner opens the window's controls above the log", () => {
		const page = aCornersPage();
		const corner = (): HTMLElement => {
			renderControls(page);
			return control(page.host, SHU_TARGETS["time-offset"]);
		};
		expect(corner().textContent.trim()).toBe("now");
		selectWindow({ span: "1h" });
		expect(corner().textContent.trim()).toBe("1h");
		expect(corner().getAttribute("aria-label")).toMatch(/^1h: the page shows records generated from .* to now$/);
		corner().click();
		const popover = document.createElement("div");
		render(page.corners.popoverTemplate(), popover);
		expect([SHU_TAG.TIME_WINDOW, SHU_TAG.PLAYBACK].map((tag) => popover.querySelector(tag)?.localName)).toEqual([SHU_TAG.TIME_WINDOW, SHU_TAG.PLAYBACK]);
	});
});

describe("the cursor's position along actuality", () => {
	const first = 1_000_000;
	const latest = first + 600_000;

	it("shows the moment out of all of actuality, so a reader can distinguish near-the-start from near-the-end", () => {
		// A ten minute run: two minutes in reads as two of ten. On its own, "2m" doesn't show where in the actuality that
		// is, which is the one thing that matters from a readout this small.
		expect(timeOffsetLabel(first + 120_000, first, latest)).toBe("2/10m");
		expect(timeOffsetLabel(first + 540_000, first, latest)).toBe("9/10m");
	});

	it("counts a short run in seconds, both halves in the same unit so they can be read against each other", () => {
		const short = first + 40_000;
		expect(timeOffsetLabel(first + 11_000, first, short)).toBe("11/40s");
	});

	it("reads now at the latest moment and beyond it, and without a cursor", () => {
		expect(timeOffsetLabel(latest, first, latest)).toBe("now");
		expect(timeOffsetLabel(latest + 1, first, latest)).toBe("now");
		expect(timeOffsetLabel(null, first, latest)).toBe("now");
	});

	it("describes the moment in words for the log corner's accessible name and tooltip, rather than the bare label", () => {
		expect(timeOffsetDescription(first + 120_000, first, latest)).toBe("2m of actuality's 10m");
		expect(timeOffsetDescription(first + 11_000, first, first + 40_000)).toBe("11s of actuality's 40s");
		expect(timeOffsetDescription(first + 20_000, first, latest), "a moment in seconds of a span in minutes").toBe("20s of actuality's 10m");
		expect(timeOffsetDescription(null, first, latest)).toBe("actuality's latest moment");
	});

	it("names the log corner by the label it shows and then the moment in words, so the visible label is part of the name", () => {
		expect(timeOffsetName({ label: "11/40s", described: "11s of actuality's 40s" })).toBe("11/40s: the log at 11s of actuality's 40s");
		expect(timeOffsetName({ label: "now", described: "actuality's latest moment" })).toBe("now: the log at actuality's latest moment");
	});
});
