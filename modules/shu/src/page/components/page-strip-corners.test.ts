// @vitest-environment jsdom
/**
 * The page strip's corners, held apart from the strip: one popover open at a time, how each corner's popover closes, what
 * the access indicator reports a reader holds and what awaits them, and the status on the strip. jsdom doesn't have a top layer, so
 * the popover's show and hide are stated by each case.
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { AWAITING_DECISION, SHU_EVENT } from "../../domains/elements.js";
import { PageStripCorners, CORNERS, awaitingOf, timeOffsetLabel } from "./page-strip-corners.js";
import { getPageTapAction, TAP_ACTION_EVENT } from "../controllers/tap-action-controller.js";
import { aControllerHost, type ControllerHostFake } from "./controller-host.test-fake.js";
import { PERMISSIONS_SUMMARY } from "./shu-permissions.js";
import { pageHolding } from "../controllers/authority-controller.test-fake.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/typed-links.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";

// The drawer renders in the popover beside the permissions extensions, which the catalog names once actuality's steps are read.
vi.mock("../controllers/catalog-controller.js", async (original) => ({ ...(await original<object>()), getUiExtensionTags: () => [] }));

/** A reference a ref opens: an individual, by its address. */
const OPENABLE = { kind: REF_DENOTES.individual, target: { persistedAs: "ChangeRequest", id: "a" } };

const PREFIX = "app-";
/** The corner used beside the view, which only its own control closes; every other corner is a picker. */
const PANEL = "playback";

type TCornersPage = { host: ControllerHostFake; corners: PageStripCorners; popover: HTMLElement & { shown: boolean } };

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
		testIdPrefix: () => PREFIX,
		anchorTop: () => host.getBoundingClientRect().top,
		readLevel: () => "all",
		activePane: () => null,
		setReadLevel: () => undefined,
	});
	corners.hostConnected();
	return { host, corners, popover };
}

/** Render the strip's corner controls and status into the host, as the strip composes them. */
function renderControls({ host, corners }: TCornersPage): void {
	render([corners.statusTemplate(), corners.controlsTemplate()], host);
}

/** Open the drawer of tap actions from its control on the strip, and render the drawer apart from the host's popover. */
function openTapActions(page: TCornersPage): HTMLElement {
	renderControls(page);
	page.host.querySelector<HTMLButtonElement>(`[data-testid="${SHU_TEST_IDS.TAP_ACTIONS.DRAWER}"]`)?.click();
	const drawer = document.createElement("div");
	render(page.corners.popoverTemplate(), drawer);
	return drawer;
}

const control = (host: HTMLElement, testId: string) => host.querySelector<HTMLElement>(`[data-testid="${PREFIX}${testId}"]`) as HTMLElement;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Press a control inside the strip that toggles the corner, as the strip's own controls do. */
function pressCorner({ host, corners }: TCornersPage, corner: (typeof CORNERS)[number]): void {
	const button = document.createElement("button");
	button.addEventListener("click", corners.toggle(corner));
	host.append(button);
	button.click();
	button.remove();
}

describe("the page strip's corners", () => {
	it("open one popover at a time above the strip, and close the corner open when its control is pressed again", async () => {
		const page = aCornersPage();
		renderControls(page);
		page.corners.openSettings();
		await settled();
		expect(page.corners.openCorner).toBe("settings");
		expect(page.popover.showPopover).toHaveBeenCalledTimes(1);
		control(page.host, "access-indicator").click();
		await settled();
		expect(page.corners.openCorner, "opening another corner replaces it").toBe("access");
		control(page.host, "access-indicator").click();
		expect(page.corners.openCorner).toBeNull();
		expect(page.popover.hidePopover).toHaveBeenCalledTimes(1);
	});

	it("close a picker on a press elsewhere, leave the playback panel open, and don't close a popover on a press inside the strip", async () => {
		const press = (at: EventTarget) => at.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }));
		const page = aCornersPage();
		renderControls(page);
		for (const corner of CORNERS) {
			pressCorner(page, corner);
			await settled();
			press(page.host);
			expect(page.corners.openCorner, `${corner}: a press inside the strip`).toBe(corner);
			press(document.body);
			expect(page.corners.openCorner, `${corner}: a press elsewhere`).toBe(corner === PANEL ? corner : null);
			page.corners.close();
		}
	});

	it("mark what awaits the reader from the detail an extension reports, and ignore a detail without a count", () => {
		expect(awaitingOf({ count: 2, ...OPENABLE })).toEqual({ count: 2, ref: OPENABLE });
		expect(awaitingOf({ count: -1, kind: "elsewhere", target: OPENABLE.target }), "the count doesn't go below zero, and other kinds don't get a ref").toEqual({
			count: 0,
			ref: null,
		});
		expect(awaitingOf({ count: 1, kind: OPENABLE.kind, target: { id: "a" } }), "nor does a target its kind doesn't name").toEqual({ count: 1, ref: null });
		expect(awaitingOf({ count: "several" })).toBeNull();
		const page = aCornersPage();
		document.dispatchEvent(new CustomEvent(AWAITING_DECISION, { detail: { count: 3, ...OPENABLE } }));
		document.dispatchEvent(new CustomEvent(AWAITING_DECISION, { detail: { count: "several" } }));
		renderControls(page);
		expect(control(page.host, "access-indicator").querySelector(".awaiting-count")?.textContent).toBe("3");
	});

	it("show on the access indicator the authority the permissions panel reports", () => {
		const page = aCornersPage();
		page.host.dispatchEvent(new CustomEvent(PERMISSIONS_SUMMARY, { detail: { holds: 1, principals: 2 } }));
		renderControls(page);
		expect(control(page.host, "access-indicator").textContent?.replace(/\s+/g, "")).toBe("all+1+2");
	});

	it("show the status on the strip while there is one", () => {
		const page = aCornersPage();
		renderControls(page);
		expect(control(page.host, "status").style.display).toBe("none");
		page.corners.setStatus("the server did not respond");
		renderControls(page);
		expect(control(page.host, "status").style.display).toBe("");
		expect(control(page.host, "status").textContent).toBe("the server did not respond");
	});

	it("name the tap-action event and its pane effect in each tooltip of the drawer", async () => {
		const page = aCornersPage();
		const drawer = openTapActions(page);
		await settled();
		const effects = [
			[SHU_TEST_IDS.TAP_ACTIONS.CLOSE, `Close (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.COLUMN_CLOSE})`],
			[SHU_TEST_IDS.TAP_ACTIONS.MINIMIZE, `Minimize (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.COLUMN_MINIMIZE})`],
			[SHU_TEST_IDS.TAP_ACTIONS.MAXIMIZE, `Maximize (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.COLUMN_MAXIMIZE})`],
			[SHU_TEST_IDS.TAP_ACTIONS.SETTINGS, `Settings (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.STATE_CHANGE})`],
			[SHU_TEST_IDS.TAP_ACTIONS.PIN, `Pin (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.STATE_CHANGE})`],
			[SHU_TEST_IDS.TAP_ACTIONS.POSITION, `Position (${TAP_ACTION_EVENT.TOGGLE} → ${SHU_EVENT.COLUMN_DOCK})`],
			[SHU_TEST_IDS.TAP_ACTIONS.COPY, `Copy (${TAP_ACTION_EVENT.TOGGLE} → ${TAP_ACTION_EVENT.COPIED})`],
		];
		for (const [testId, title] of effects) expect(drawer.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)?.title).toBe(title);
	});

	it("hold the tap actions in a drawer, which closes as one is chosen, and let the primed action go from the strip", async () => {
		const page = aCornersPage();
		expect(page.host.querySelector(`[data-testid="${SHU_TEST_IDS.TAP_ACTIONS.CLOSE}"]`), "the strip doesn't show the actions themselves").toBeNull();
		const drawer = openTapActions(page);
		await settled();
		expect(page.corners.openCorner).toBe("tapActions");
		drawer.querySelector<HTMLButtonElement>(`[data-testid="${SHU_TEST_IDS.TAP_ACTIONS.CLOSE}"]`)?.click();
		expect(page.corners.openCorner, "choosing an action closes the drawer").toBeNull();
		expect(getPageTapAction().state.get().primed).toBe("close");
		renderControls(page);
		expect(page.host.querySelector(`[data-testid="${SHU_TEST_IDS.TAP_ACTIONS.NOTICE}"]`)?.textContent).toContain("Close");
		page.host.querySelector<HTMLButtonElement>(`[data-testid="${SHU_TEST_IDS.TAP_ACTIONS.CANCEL}"]`)?.click();
		expect(getPageTapAction().state.get().primed).toBeNull();
		renderControls(page);
		expect(page.host.querySelector(`[data-testid="${SHU_TEST_IDS.TAP_ACTIONS.CANCEL}"]`), "the cancel shows only while an action is primed").toBeNull();
	});

	it("close the drawer on Escape", async () => {
		const page = aCornersPage();
		openTapActions(page);
		await settled();
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(page.corners.openCorner).toBeNull();
	});

	it("returns focus to the drawer control after Escape without changing focus on a press elsewhere", async () => {
		const page = aCornersPage();
		openTapActions(page);
		await settled();
		const action = page.popover.appendChild(document.createElement("button"));
		action.focus();
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(document.activeElement).toBe(page.host.querySelector(`[data-testid="${SHU_TEST_IDS.TAP_ACTIONS.DRAWER}"]`));
		page.host.querySelector<HTMLButtonElement>(`[data-testid="${SHU_TEST_IDS.TAP_ACTIONS.DRAWER}"]`)?.click();
		await settled();
		const elsewhere = document.body.appendChild(document.createElement("input"));
		elsewhere.focus();
		elsewhere.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		expect(page.corners.openCorner).toBeNull();
		expect(document.activeElement).toBe(elsewhere);
	});

	it("fits the available height above the dock and keeps its right edge inside the viewport", async () => {
		const page = aCornersPage();
		vi.spyOn(page.host, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 40, 100, 24));
		renderControls(page);
		const trigger = page.host.querySelector<HTMLButtonElement>(`[data-testid="${SHU_TEST_IDS.TAP_ACTIONS.DRAWER}"]`);
		expect(trigger).not.toBeNull();
		if (trigger === null) throw new Error("the page strip didn't render its tap-actions control");
		vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(new DOMRect(window.innerWidth - 24, 40, 24, 24));
		trigger.click();
		await settled();
		expect(page.popover.style.maxHeight).toBe("36px");
		expect(page.popover.style.bottom).toBe(`${window.innerHeight - 36}px`);
		expect(page.popover.style.right).toBe("4px");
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
});
