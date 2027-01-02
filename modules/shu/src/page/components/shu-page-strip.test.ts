// @vitest-environment jsdom
/**
 * The page strip stands along the bottom of the page whatever is docked above it. It names the search and the columns in
 * its breadcrumb, shows the page's status, opens, closes and pins the docked pane, and changes the level records are selected at.
 */
import { declareCatalog } from "../../test/catalog-fixture.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { ShuPageStrip } from "./shu-page-strip.js";
import { ShuColumnPane } from "./shu-column-pane.js";
import "./shu-breadcrumb.js";
import { SHU_ATTR, SHU_TAG, SHU_VIEW_TITLE } from "../../domains/elements.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { appAccessLevel, selectAccessLevel } from "../controllers/view-query-controller.js";
import { activePane, dockedPane, pageContext, pageDrawer, pageStatus, pageTrail, stripPanes } from "../controllers/page-cell-controller.js";
import { openAuthority } from "../controllers/remedy-controller.js";
import { carryAnActuality, setupShuTest, storeFields, mounted } from "../../test/setup.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

type TStrip = InstanceType<typeof ShuPageStrip>;
type TPane = InstanceType<typeof ShuColumnPane>;
type TTrail = { state: { queryLabel: string; columns: string[]; activeIndex: number } };

function mountStrip(): Promise<TStrip> {
	return mounted(new ShuPageStrip());
}

/** A pane docked along the bottom of the page, closed to its strip. */
async function mountDockedPane(): Promise<TPane> {
	const pane = new ShuColumnPane();
	pane.setAttribute("label", "Actions");
	pane.dataset.columnKey = "actions";
	pane.setDocked(true);
	await mounted(pane);
	return pane;
}

const control = (strip: TStrip, target: string) => strip.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(target)) as HTMLButtonElement;

/** Let the pane render and state itself as docked, then let the strip render what that states. */
async function settled(pane: TPane, strip: TStrip): Promise<void> {
	await pane.updateComplete;
	await strip.updateComplete;
}

function trailOf(strip: TStrip): TTrail["state"] {
	const breadcrumb = strip.shadowRoot?.querySelector(SHU_TAG.BREADCRUMB);
	if (!breadcrumb) throw new Error("the page strip doesn't render a breadcrumb");
	return (breadcrumb as unknown as TTrail).state;
}

describe("the page strip", () => {
	let teardown: () => void;
	beforeEach(() => {
		teardown = setupShuTest().teardown;
		// The page is a record of actuality, and actuality doesn't declare an extension for the strip.
		carryAnActuality();
		declareCatalog(buildConcernCatalog(mapDefinitionsToDomains([], resolveOrigin), []));
		pageContext.set(null);
		pageStatus.set("");
		pageTrail.set("All");
		stripPanes.set([]);
		activePane.set(null);
		dockedPane.set(null);
	});
	afterEach(async () => {
		// A docked pane that leaves the page changes what the strip draws, so the strip draws that before the page ends.
		const pane = document.querySelector<TPane>(SHU_TAG.COLUMN_PANE);
		pane?.remove();
		if (pane) await settled(pane, document.querySelector(SHU_TAG.PAGE_STRIP) as TStrip);
		teardown();
	});

	it("names the search, the strip's columns and the column the reader is on in its breadcrumb, and not a docked pane", async () => {
		const strip = await mountStrip();
		pageTrail.set("Email");
		stripPanes.set([
			{ key: "query", label: "", query: true, docked: false },
			{ key: "cmt-1", label: "Note", query: false, docked: false },
			{ key: "actions", label: "Actions", query: false, docked: true },
			{ key: "cmt-2", label: "Reply", query: false, docked: false },
		]);
		activePane.set("cmt-2");
		await strip.updateComplete;
		expect(trailOf(strip).queryLabel).toBe("Email");
		expect(trailOf(strip).columns, "the breadcrumb names each column after the query").toEqual(["Note", "Reply"]);
		expect(trailOf(strip).activeIndex, "and the one the reader is on, counted from the query").toBe(2);
	});

	it("states the search and what it found in the breadcrumb's search entry, without a type control", async () => {
		const strip = await mountStrip();
		pageTrail.set("Email: 3");
		await strip.updateComplete;
		expect(strip.shadowRoot?.querySelector(SHU_TAG.COMBOBOX), "the Index settings hold the type").toBeNull();
		expect(trailOf(strip).queryLabel, "the search and its count").toBe("Email: 3");
	});

	it("links to the views the instance declares, so a reader reaches each from any screen", async () => {
		const strip = await mountStrip();
		const link = control(strip, SHU_TARGETS["views-link"]);
		expect(link.textContent).toBe(SHU_VIEW_TITLE.views);
		expect(link.getAttribute("href")).toBe(paneHref({ paneType: "component", tag: SHU_TAG.VIEWS_PICKER, label: SHU_VIEW_TITLE.views }));
	});

	it("shows the page's status", async () => {
		const strip = await mountStrip();
		pageStatus.set("3 results");
		await strip.updateComplete;
		expect(control(strip, SHU_TARGETS.status).textContent).toBe("3 results");
	});

	it("starts with settings closed and shares the direct corner's state with its tap action", async () => {
		storeFields(SHU_TAG.PAGE_STRIP, "", { showControls: true });
		const strip = await mountStrip();
		const trigger = control(strip, SHU_TARGETS["page-settings"]);
		const popover = strip.renderRoot.querySelector<HTMLElement>(".corner-popover");
		if (popover === null) throw new Error("The page strip didn't render its shared drawer");
		popover.showPopover = vi.fn();
		expect(trigger.getAttribute(SHU_ATTR.ARIA_EXPANDED)).toBe("false");
		expect(strip.isTapActionApplied("settings")).toBe(false);
		trigger.click();
		await strip.updateComplete;
		expect(trigger.getAttribute(SHU_ATTR.ARIA_EXPANDED)).toBe("true");
		expect(strip.isTapActionApplied("settings")).toBe(true);
		expect(strip.renderRoot.querySelector(SHU_TAG.THEME_SWITCH)).not.toBeNull();
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		await strip.updateComplete;
		expect(trigger.getAttribute(SHU_ATTR.ARIA_EXPANDED)).toBe("false");
		expect(strip.isTapActionApplied("settings")).toBe(false);
		strip.applyTapAction("settings");
		await strip.updateComplete;
		expect(trigger.getAttribute(SHU_ATTR.ARIA_EXPANDED)).toBe("true");
		strip.applyTapAction("settings");
		await strip.updateComplete;
		expect(trigger.getAttribute(SHU_ATTR.ARIA_EXPANDED)).toBe("false");
	});

	it("opens and closes the docked pane, and holds its controls disabled where a pane isn't docked", async () => {
		const strip = await mountStrip();
		expect(control(strip, SHU_TARGETS["dock-toggle"]).disabled, "a pane isn't docked").toBe(true);
		const pane = await mountDockedPane();
		await settled(pane, strip);
		expect(control(strip, SHU_TARGETS["dock-toggle"]).disabled).toBe(false);
		control(strip, SHU_TARGETS["dock-toggle"]).click();
		await settled(pane, strip);
		expect(pane.isCollapsed, "the toggle opens the docked pane").toBe(false);
		const toggle = control(strip, SHU_TARGETS["dock-toggle"]);
		expect([toggle.classList.contains("pane-icon"), toggle.getAttribute(SHU_ATTR.ARIA_EXPANDED), toggle.title], "the shared icon control").toEqual([
			true,
			"true",
			"Close the docked pane",
		]);
		toggle.click();
		await settled(pane, strip);
		expect(pane.isCollapsed, "and closes it").toBe(true);
	});

	it("changes the level the page selects records at, and shows the level the page's address states", async () => {
		const strip = await mountStrip();
		const popover = strip.shadowRoot?.querySelector<HTMLElement>(".corner-popover") as HTMLElement;
		// jsdom doesn't have a top layer, so the popover's show doesn't change its state.
		popover.showPopover = () => undefined;
		control(strip, SHU_TARGETS["access-indicator"]).click();
		await strip.updateComplete;
		const choice = strip.shadowRoot?.querySelector(SHU_TAG.PERMISSIONS)?.shadowRoot?.querySelector<HTMLSelectElement>(targetSelector(SHU_TARGETS["read-level"]));
		if (choice === null || choice === undefined) throw new Error("the access panel offers no choice of the level");
		choice.value = Access.unrestricted;
		choice.dispatchEvent(new Event("change"));
		expect(appAccessLevel()).toBe(Access.unrestricted);
		await strip.updateComplete;
		expect(control(strip, SHU_TARGETS["access-indicator"]).textContent, "the indicator shows the level chosen").toContain(Access.unrestricted);
		selectAccessLevel(AccessQuery.all);
		await strip.updateComplete;
		expect(control(strip, SHU_TARGETS["access-indicator"]).textContent, "and the level another control of the page chooses").toContain(AccessQuery.all);
	});

	it("opens the authority panel above the access indicator where a remedy opens it from elsewhere in the page", async () => {
		pageDrawer.set(null);
		const strip = await mountStrip();
		const popover = strip.shadowRoot?.querySelector<HTMLElement>(".corner-popover") as HTMLElement;
		const shown = vi.fn();
		popover.showPopover = shown;
		openAuthority();
		await strip.updateComplete;
		expect(control(strip, SHU_TARGETS["access-indicator"]).getAttribute(SHU_ATTR.ARIA_EXPANDED)).toBe("true");
		expect(strip.shadowRoot?.querySelector(SHU_TAG.PERMISSIONS), "the panel lists what holds here").not.toBeNull();
		expect(shown).toHaveBeenCalledOnce();
		pageDrawer.set(null);
	});
});
