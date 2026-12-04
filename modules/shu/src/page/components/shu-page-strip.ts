/**
 * <shu-page-strip> renders the strip along the bottom of the page, under whatever is docked. It holds the control that
 * opens and closes the docked pane, the page's status, the breadcrumb of the search and the columns, and the corner
 * controls. The corner controls hold the read access level, actuality's time and playback,
 * and the settings.
 */
import { ARIA_PARTS } from "../../domains/aria.js";
import { fieldLabel } from "../../domains/aria.js";
import { ViewQuerySchema } from "../domains/view-query.js";
import { controlState } from "./accessible-attributes.js";
import { html, type CSSResultGroup, type TemplateResult } from "lit";
import * as z from "zod";
import type { AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { ShuElement, type TLinkedData, type TTapActions } from "./shu-element.js";
import { PageStripCorners } from "./page-strip-corners.js";
import { FootprintController } from "./footprint.js";
import { loadSlotExtensions } from "./slot-extensions.js";
import { SignalController } from "../controllers/signal-controller.js";
import { activePane, dockedPane, pageContext, pageStatus, pageTrail, pageTypes, stripPanes } from "../controllers/page-cell-controller.js";
import { PAGE_STRIP_FOOTPRINT, PERMISSIONS_SLOT, SEARCH_SLOT, SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { isOffline } from "../controllers/hydration-controller.js";
import { subscribeBatchedEvents } from "../controllers/event-stream-controller.js";
import { reportToRun } from "../controllers/client-log-controller.js";
import { PAGE_STRIP_STYLES } from "./page-strip-styles.js";
import type { ShuColumnPane } from "./shu-column-pane.js";
import { TimelineViewController } from "../controllers/timeline-view-controller.js";
import { appAccessLevel } from "../controllers/view-query-controller.js";
import { PAGE_DRAWER } from "../domains/settings.js";
import "./shu-breadcrumb.js";
import "./shu-combobox.js";

export const PageStripSchema = z.object({});

export class ShuPageStrip extends ShuElement<typeof PageStripSchema> {
	/** The page's time cursor, which the strip's corners show. */
	readonly #timeline = new TimelineViewController(this, { onMove: (cursor) => this.#corners.showTime(cursor) });
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static schema = PageStripSchema;
	static domainSelector = SHU_TAG.PAGE_STRIP;
	static observedHtmlAttributes = ["api-base", "testid-prefix"];

	static get styles(): CSSResultGroup {
		return PAGE_STRIP_STYLES;
	}

	/** The read access level the access indicator shows. It holds the context's level until a reader changes it. */
	#readLevel: AccessQueryLevel = appAccessLevel();
	/** The corner controls and their popover. They hold the settings, the access level and authority, the time offset and playback, and the status. */
	#corners = new PageStripCorners(this, {
		testIdPrefix: () => this.testIdPrefix,
		anchorTop: () => this.#anchorTop(),
		readLevel: () => this.#readLevel,
		setReadLevel: (level) => this.#setReadLevel(level),
		activePane: () => this.#paneElement(activePane.get() ?? undefined),
	});
	#context = new SignalController(this, pageContext, (context) => {
		if (context) this.#readLevel = context.readLevel;
	});
	#trail = new SignalController(this, pageTrail, () => this.#updateBreadcrumb());
	#panes = new SignalController(this, stripPanes, () => this.#updateBreadcrumb());
	#activePane = new SignalController(this, activePane, () => this.#updateBreadcrumb());
	#docked = new SignalController(this, dockedPane, () => undefined);
	#status = new SignalController(this, pageStatus, (status) => this.#corners.setStatus(status));
	/** The types the page searches, as the search states them. The strip offers them beside what the search found. */
	#types = new SignalController(this, pageTypes, () => undefined);
	/** The strip's height, which a docked pane stands above. */
	#footprint = new FootprintController(this, PAGE_STRIP_FOOTPRINT, () => this.offsetHeight);

	constructor() {
		super(PageStripSchema, {});
	}

	protected override tapActions(): TTapActions {
		return { ...super.tapActions(), settings: { applied: () => this.#corners.openCorner === PAGE_DRAWER.SETTINGS, apply: this.#corners.toggleSettings } };
	}

	private get testIdPrefix(): string {
		return this.getAttribute("testid-prefix") || "";
	}

	protected override onConnected(): void {
		// A click in the strip opens, closes and pins the docked pane, so it isn't a click elsewhere that closes the pane.
		this.setAttribute(SHU_ATTR.DOCK_CONTROLS, "");
		void loadSlotExtensions(SHU_TAG.PAGE_STRIP, [PERMISSIONS_SLOT], () => this.requestUpdate()).catch((err) =>
			reportToRun("warn", SHU_TAG.PAGE_STRIP, "optional UI extensions failed to load", { error: errorDetail(err) }),
		);
		// Actuality moving on changes the cursor's position in it.
		if (!isOffline()) this.autoTeardown(subscribeBatchedEvents({ onBatch: () => this.#corners.showTime(this.#timeline.cursor) }));
	}

	/** Shows the cursor's position in actuality. It reads `now` while every view shows now, and an offset once a reader pins a moment. */

	protected updated(): void {
		this.#updateBreadcrumb();
	}

	/** Change the read access level at which the query reads, as the access panel requests. */
	#setReadLevel(level: AccessQueryLevel): void {
		this.#readLevel = level;
		this.dispatchEvent(new CustomEvent(SHU_EVENT.FILTER_CHANGE, { detail: { asked: true, readLevel: level }, bubbles: true, composed: true }));
		this.requestUpdate();
	}

	/** Names the search, then the columns, then the reader's active column. A docked pane isn't a column. */
	#updateBreadcrumb(): void {
		const breadcrumb = this.shadowRoot?.querySelector(SHU_TAG.BREADCRUMB) as (HTMLElement & { setTrail?: (label: string, cols: string[], active: number) => void }) | null;
		if (!breadcrumb?.setTrail) return;
		const columns = this.#panes.state.filter((pane) => !pane.docked);
		breadcrumb.setTrail(
			this.#trail.state,
			columns.filter((pane) => !pane.query).map((pane) => pane.label),
			columns.findIndex((pane) => pane.key === this.#activePane.state),
		);
	}

	/** The docked pane's element, where a pane is docked. */
	#dockedPaneElement(): ShuColumnPane | null {
		return this.#paneElement(this.#docked.state?.key);
	}

	/** The element of the pane `key`, where it is shown. */
	#paneElement(key: string | undefined): ShuColumnPane | null {
		if (key === undefined) return null;
		return (Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).find((pane) => (pane as HTMLElement).dataset.columnKey === key) as ShuColumnPane | undefined) ?? null;
	}

	/** A popover opens above the strip, or above an open docked pane, so it doesn't cover the pane's input line. */
	#anchorTop(): number {
		const top = this.getBoundingClientRect().top;
		const docked = this.#docked.state?.open ? this.#dockedPaneElement() : null;
		return docked ? Math.min(top, docked.getBoundingClientRect().top) : top;
	}

	/** States the type a reader chose on the document. The search reads it wherever the actions bar stands. */
	#onTypeChange = (e: CustomEvent): void => {
		const key = e.detail?.value;
		if (key) this.dispatchEvent(new CustomEvent(SHU_EVENT.TYPE_CHOOSE, { detail: { key }, bubbles: true, composed: true }));
	};

	#onDockToggle = (): void => {
		const pane = this.#dockedPaneElement();
		if (!pane) return;
		if (this.#docked.state?.open) pane.close();
		else pane.open();
	};

	render(): TemplateResult {
		const docked = this.#docked.state;
		const prefix = this.testIdPrefix;
		return html`<div class="page-strip">
			${this.#corners.popoverTemplate()}
			<button class="pane-icon dock-toggle" ?disabled=${!docked} ${controlState(ARIA_PARTS.expanded, docked?.open ?? false)} aria-label=${docked?.open ? "Close the docked pane" : "Open the docked pane"}
				data-testid=${`${prefix}dock-toggle`} @click=${this.#onDockToggle}>${docked?.open ? "▾" : "▴"}</button>
			${this.#corners.statusTemplate()}
			<shu-breadcrumb
				><shu-combobox slot=${SEARCH_SLOT} class="type-select" testid=${`${prefix}type-select`} label=${fieldLabel(ViewQuerySchema.shape.label)} placeholder="type..." .options=${this.#types.state.options}
					.value=${this.#types.state.selected} .shown=${this.#trail.state} @combo-change=${this.#onTypeChange}
					@click=${(e: Event) => e.stopPropagation()}></shu-combobox
			></shu-breadcrumb>
			${this.#corners.controlsTemplate()}
		</div>`;
	}
}

defineElement(SHU_TAG.PAGE_STRIP, ShuPageStrip);
