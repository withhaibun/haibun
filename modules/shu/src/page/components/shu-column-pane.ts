/**
 * <shu-column-pane>: Resizable column container. Uses <slot> for content
 * projection. Active state via attribute (without a re-render). Resize drag handle
 * on right edge. Dispatches column-close, column-resize, column-minimize,
 * column-maximize, column-activate, column-expand events.
 *
 * Collapsed, the pane renders the `spine` slot in place of the default one. Only one of the two slots exists at a
 * time, so a column's main view is not rendered while it is collapsed, and a spine view is not rendered while it is
 * not: an unslotted child stays in the DOM, keeping its state and its data, without being rendered. A column that
 * doesn't declare a spine view collapses to the rotated label alone, as before.
 *
 * A column can instead declare that its spine is a narrow form of ITSELF (`rendersOwnSpine`). Then the default slot is
 * what the strip renders and the column is marked as serving as the spine, so a part it already owns: the log's scroll
 * rail: stays where it is rather than being copied into a second element that would have to be kept in step.
 *
 * The visual chrome is built entirely from `--shu-…` tokens (defined in styles.ts);
 * theme/scale/responsive shifts happen there, never inside this component.
 * Active toggle state (controls-on, maximized, pinned, minimized) is reflected
 * onto the host element as boolean attributes so CSS selectors highlight the
 * relevant button via `[aria-pressed=true]` from the SHU button base style.
 *
 * A pane is placed in the strip or docked along the bottom of the app, as the same pane with its axes transposed: docked,
 * its height is a share of the app where a column's width is a share of the strip, its resize handle is its top edge,
 * and its collapsed form is its spine laid out along the width, in the header row. The pane stays where it is in the DOM
 * either way, so its view isn't disconnected. `PaneDock` holds what docking adds.
 */
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { STEP_ASKS } from "@haibun/core/lib/domains/hypermedia.js";
import { DENOTES, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { ShuElement, type TColumnAction, type TLinkedData, type TTapActions, type TAnyShuElement } from "./shu-element.js";
import { callsAmongLinksOf } from "../derivations/card-model.js";
import type { ShuRecordSteps } from "./shu-record-steps.js";
import "./shu-record-steps.js";
import { PAGE_STRIP_FOOTPRINT, SHU_EVENT, SHU_ATTR, SPINE_SLOT, SHU_TAG, DRAG_THRESHOLD_PX, TapActionSchema, LOGIC_VIEW, RPC_METHOD } from "../../domains/elements.js";
import { defineElement, partRead } from "../controllers/element-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import { loadTpl } from "./load-renders.js";
import { ColumnPaneSchema } from "../../domains/schemas.js";
import { ACTIVE_PANE_SHARES, INDEX_PANE_KEY, PANE_STATE_ACTIONS, paneStateTitle } from "../../domains/elements.js";
import { ARIA_PARTS } from "../../domains/aria.js";
import { controlState, labelledAs, setAccessible } from "./accessible-attributes.js";
import { SHU_BOUNDED_PARTS_CSS, SHU_METADATA_CSS, iconToggle, shuBaseStyles, disclosure, WRAPPED_COLUMNS_QUERY } from "./styles.js";
import { requestPaneFrom } from "../controllers/pane-controller.js";
import { columnActionsPane, pageDrawer, returnedPlaces } from "../controllers/page-cell-controller.js";
import { PAGE_DRAWER } from "../domains/settings.js";
import { startPointerDrag } from "./pointer-drag.js";
import { PaneDock } from "./pane-dock.js";
import type { ShuScrollbar } from "./shu-scrollbar.js";
import { catalog, hasCatalog } from "../controllers/catalog-controller.js";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { graphMarkTpl, MARK_SHAPE } from "./graph-marks.js";
import { describedTpl, domainRef, originLink, paneTitleTpl, sourceRef, typeRef } from "./shu-ref.js";
import { paneKeyOf, paneTypeOf } from "../derivations/pane-kinds.js";
import type { TPanePlace, TScrolledPart } from "../domains/entry-places.js";
import { queryComposed } from "../domains/element-shapes.js";
import { provideColumnPane } from "../controllers/column-pane-context.js";
import { OfferedSteps, PaneAccess } from "../controllers/pane-access-controller.js";
import { stepsOpening } from "../controllers/registry-controller.js";
import { paneAccessTpl } from "./pane-access.js";
import { paneLacksSaid } from "./held.js";
import { stepControl } from "./step-control.js";
import { ANNOTATES_A_PASSAGE } from "../domains/entity.js";
import { revealInDocument } from "./reveal.js";
import { ShuSelectionOffers } from "./shu-selection-offers.js";
import type * as z from "zod";
import { jsonTpl } from "./json-disclosure.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

const CLASS = { HEADER: "pane-header", LABEL: "pane-label", CONTENT: "pane-content", SPINE: "pane-spine", RESIZE: "resize-handle", DRAGGING: "dragging" } as const;
/** The label of the action that plans a path to the record a pane shows. */
export const PLAN_A_PATH_SAID = "Plan a path";

/** What a view's inspection states of a view that doesn't summarize. */
const NO_SUMMARY = "This view doesn't summarize what it shows.";
/** What a drag along the right edge of a pane whose view scrolls on a rail does, chosen by its first movement's axis. */
const EDGE_DRAG = { RESIZE: "resize", SEEK: "seek" } as const;
type TEdgeDrag = (typeof EDGE_DRAG)[keyof typeof EDGE_DRAG];
const FIELD = ColumnPaneSchema.keyof().enum;

const MIN_RESIZED_WIDTH = 120;

/** The release of a press, which activates the pane where the press began in it. */
const PRESS_RELEASE = "pointerup";
/** The events that end a press: its release, wherever it lands, and the browser's cancel. */
const PRESS_ENDS = [PRESS_RELEASE, "pointercancel"] as const;

export class ShuColumnPane extends ShuElement<typeof ColumnPaneSchema> {
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static override observedHtmlAttributes = [SHU_ATTR.IS_LAST, SHU_ATTR.GROWS, SHU_ATTR.DATA_MAXIMIZED];

	static styles = [
		shuBaseStyles,
		// A view's own z-index, such as an embedded scene's enter-VR button, stays inside its pane, so it doesn't paint over a
		// docked pane or press through its controls.
		// The label runs from the top of the strip and the controls are placed at its bottom. Without this they pack against the
		// label, which leaves them wherever the label's text happens to end. A header sized to its content (one with a spine below
		// it) doesn't have free space, so this doesn't change its layout.
		// A spine takes the height the rotated label does not, so the label stays readable at the top of the strip and the spine
		// view gets the rest. Its own width governs the strip, which is why the collapsed cap lifts here.
		// The spine box takes the height the header does not, but only once a column has a spine view to put in it. A column that
		// doesn't declare one renders the slot (so one attached later still renders) without an element assigned to it, and an
		// empty box claiming half the strip is what pushed that column's controls to the middle of it.
		// Docked: the same pane along the bottom of the app, its axes transposed. It overlays the columns, is as tall as its
		// remembered share of the app while open, and collapses to one row along the width.
		// Above the page strip, whose height the strip publishes on the app.
		// Closed, the elements of a column's strip lie in one row: the header's label, the spine, then the header's controls. The
		// header doesn't draw a box of its own, so its label and controls lie in that row.
		// Above the content it heads: a view that positions anything (the graph's canvas fills its box) would otherwise paint over
		// the pane's own controls, and a reader could not press them.
		// A spine is the width of the strip and doesn't grow wider: its view sizes to that rather than scrolling inside it, or a
		// few pixels of spill, a slider knob's label for example, become native scrollbars in a strip too narrow to use them.
		// A declared spine view is a line down the strip, so it keeps its own width and the box centres it. A column serving as
		// its OWN spine keeps the stretch above: its rail must stay exactly where it is when the column is open, and centring a
		// narrowed column would move it.
		css`
		:host {
			display: flex; flex-direction: column;
			min-width: calc(var(--shu-space-6) * 4);
			min-height: 0; overflow: hidden; position: relative;
			flex: 1;
			background: var(--shu-bg);
			isolation: isolate;
		}
		/* A pane comes out of the one it was opened from, whose edge to it is drawn down its side. */
		:host(:not([docked], [collapsed])) { animation: pane-comes 260ms ease-out; }
		:host(:not([docked], [collapsed], [column-type="query"]))::before { content: ""; position: absolute; inset: 0 auto 0 0; z-index: 2; width: calc(var(--shu-border-w) * 2); background: var(--shu-pred); pointer-events: none; transform-origin: top; animation: edge-drawn 360ms ease-out; }
		:host([is-last]) .resize-handle { display: none; }
		:host([is-last]) { box-shadow: none; }
		:host([collapsed]) {
			flex: 0 0 auto;
			min-width: calc(var(--shu-icon-btn) + var(--shu-space-3) * 2);
			max-width: calc(var(--shu-icon-btn) + var(--shu-space-3) * 2);
			cursor: pointer;
			transition: max-width 0.2s ease, min-width 0.2s ease;
		}
		:host([collapsed]) .resize-handle { display: none; }
		:host([collapsed]) .pane-header {
			writing-mode: vertical-lr; text-orientation: mixed;
			padding: var(--shu-space-4) var(--shu-space-2);
			flex: 1;
			align-items: center;
			justify-content: space-between;
		}
		:host([collapsed][has-spine]) {
			min-width: var(--shu-spine-w);
			max-width: var(--shu-spine-w);
		}
		:host([collapsed][has-spine]) .pane-header { flex: 0 0 auto; }
		.pane-spine { flex: 0 0 auto; min-height: 0; overflow: hidden; display: flex; justify-content: center; }
		:host([has-spine]) .pane-spine { flex: 1; }
		/* U-DECISION: the details take at most half the pane and scroll within it, so an open disclosure, such as a view's Schema, leaves
		   the view and its head controls in reach rather than pushing them out of the pane, which clips what doesn't fit. */
		${unsafeCSS(SHU_BOUNDED_PARTS_CSS)}
		.pane-declaration { padding: var(--shu-space-2) var(--shu-space-3); border-bottom: var(--shu-border-w) solid var(--shu-border); }
		:host([docked]) {
			position: absolute; left: 0; right: 0; bottom: var(${unsafeCSS(PAGE_STRIP_FOOTPRINT)}, 0px); z-index: 20;
			flex: none; min-width: 0; max-width: none;
			/* The pane stands above the page strip, so however tall it is asked to be, its head and its controls stay in the window. */
			box-sizing: border-box; overflow: hidden; max-height: calc(100% - var(${unsafeCSS(PAGE_STRIP_FOOTPRINT)}, 0px));
			border-top: var(--shu-border-w) solid var(--shu-border);
			box-shadow: none;
		}
		:host([docked][collapsed]), :host([docked][collapsed][has-spine]) {
			min-width: 0; max-width: none; cursor: default;
			flex-direction: row; align-items: center; gap: var(--shu-space-2);
			min-height: var(--shu-row-h); padding: 0 var(--shu-space-3);
			background: var(--shu-bg-soft); ${unsafeCSS(SHU_METADATA_CSS)}
		}
		:host([docked][collapsed][active]), :host([active]) .pane-header { background: var(--shu-accent-soft); color: var(--shu-accent); }
		:host([docked][collapsed]) .pane-header { display: contents; writing-mode: horizontal-tb; }
		:host([docked][collapsed]) .pane-label { flex: 0 1 auto; }
		:host([docked][collapsed]) .pane-spine { order: 1; flex: 1; min-width: 0; align-self: stretch; justify-content: flex-start; }
		:host([docked][collapsed]) .column-actions { order: 2; margin-left: auto; }
		:host([docked]) .resize-handle { top: 0; left: 0; right: 0; width: auto; height: var(--shu-resize-w); cursor: row-resize; }
		:host([docked]) .resize-handle::after { top: 0; left: 0; right: 0; bottom: auto; width: auto; height: 2px; }
		:host([docked]) .resize-handle:hover::after, :host([docked]) .resize-handle.dragging::after { width: auto; height: 4px; }
		:host([docked][collapsed]) .resize-handle { display: none; }
		:host([column-type="query"]) { position: sticky; left: 0; z-index: 1; background: var(--shu-bg); }
		.pane-header {
			position: relative; z-index: 1;
			display: flex; align-items: center;
			min-height: var(--shu-row-h);
			padding: 0 var(--shu-space-3);
			background: var(--shu-bg-soft);
			${unsafeCSS(SHU_METADATA_CSS)}
			border-bottom: var(--shu-border-w) solid var(--shu-border);
			flex-shrink: 0;
			gap: var(--shu-space-2);
		}
		:host([active]) { box-shadow: inset 0 2px 0 0 var(--shu-accent); }
		:host([active]:not([collapsed]):not([docked])) { flex-grow: ${unsafeCSS(ACTIVE_PANE_SHARES)}; }
		.pane-label {
			overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
			flex: 1; min-width: 0;
		}
		.pane-content { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
		.column-actions { display: flex; flex: none; align-items: center; writing-mode: horizontal-tb; }
		.pane-content ::slotted(*) { flex: 1; min-height: 0; overflow: auto; }
		.pane-spine ::slotted(*) { flex: 1; min-width: 0; min-height: 0; overflow: hidden; }
		.pane-spine slot[name="spine"]::slotted(*) { flex: 0 1 auto; }
		.resize-handle {
			position: absolute; top: 0; right: 0;
			width: var(--shu-resize-w); height: 100%;
			cursor: col-resize; z-index: 4;
			background: transparent;
			touch-action: none;
		}
		.resize-handle::after {
			content: ""; position: absolute;
			top: 0; bottom: 0; right: 0;
			width: 2px;
			background: var(--shu-border-strong);
			pointer-events: none;
			transition: width 0.1s ease, background 0.1s ease;
		}
		shu-record-steps { margin: 0; }
		.resize-handle:hover::after, .resize-handle.dragging::after { width: 4px; background: var(--shu-accent); }
		@media ${unsafeCSS(WRAPPED_COLUMNS_QUERY)} {
			:host { border-right: none; border-bottom: var(--shu-border-w) solid var(--shu-border); }
			:host([column-type="query"]) { position: static; min-width: 0; }
			.resize-handle { display: none; }
		}
	`,
	];

	constructor() {
		super(ColumnPaneSchema, {
			label: "",
			active: false,
			minimized: false,
			maximized: false,
			docked: false,
			closable: true,
			pinned: false,
			details: false,
			schemaOpen: false,
			columnType: "query",
		});
		provideColumnPane(this);
	}

	static attributeFields = {
		label: FIELD.label,
		active: FIELD.active,
		closable: "closable",
		pinned: "pinned",
		"column-type": "columnType",
		"data-maximized": "maximized",
		docked: "docked",
	};

	/** Width, a docked pane's height and whether it is open, user-minimize, pin, details and the Schema disclosure are kept per column across reloads (ShuElement.persistFields), keyed by the column's identity; `pinned` is a bidirectional attributeField, so restoring it re-asserts the `pinned` attribute the pane strip's prune reads. Maximize isn't kept: the page's route alone states it. */
	static persistFields = ["width", "height", "dockOpen", "minimized", "pinned", "details", "schemaOpen"] as const;

	/** A pane's persistence identity is its column key (assigned before attach by the pane strip; "query" for the root pane). A pane without one doesn't persist. */
	protected override get persistKey(): string | null {
		return this.dataset.columnKey ?? null;
	}

	/** Transient accordion auto-collapse (strip layout), unioned with the persisted `minimized` state into the `collapsed` attribute. */
	#accordionCollapsed = false;

	get accordionCollapsed(): boolean {
		return this.#accordionCollapsed;
	}

	/** Whether a docked pane stands at its strip, as the reader left it, which is apart from a column's minimize. */
	get #dockClosed(): boolean {
		return !(this.state.dockOpen ?? this.state.pinned);
	}

	/** What docking adds: the open height, the top-edge drag, the footprint, and closing on a click elsewhere. */
	#dock = new PaneDock(this, {
		key: () => this.dataset.columnKey ?? "",
		docked: () => this.docked,
		closed: () => this.#dockClosed,
		setClosed: (closed) => this.#setDockClosed(closed),
		maximized: () => this.state.maximized,
		pinned: () => this.state.pinned,
		height: () => this.state.height,
		setHeight: (share) => this.setState({ height: share }),
	});

	/** Whether the pane is docked along the bottom of the app. */
	get docked(): boolean {
		return this.state.docked;
	}

	/** Dock the pane or return it to the strip, open where `open` indicates: a pane the reader docks opens, and a pane docked by
	 *  an address stands as the reader left it. A change of placement ends a maximize, which fills the axis the pane
	 *  leaves. */
	setDocked(docked: boolean, open = this.state.dockOpen): void {
		if (docked === this.docked) return;
		this.setMaximized(false);
		this.setState({ docked, ...(open === undefined ? {} : { dockOpen: open }) });
		this.#reflectLayout();
	}

	#setDockClosed(closed: boolean): void {
		if (closed === this.#dockClosed) return;
		this.setState({ dockOpen: !closed });
		this.#reflectLayout();
	}

	/** Open the pane: a docked pane opens from its strip, and a collapsed column requests that the strip expand it. */
	open(): void {
		if (this.docked) return this.#setDockClosed(false);
		if (this.isCollapsed) this.dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_EXPAND, { bubbles: true, composed: true }));
	}

	/** Open the pane for what the page's address names, unless the reader returned to an entry of the history, as a reload does, at which they had closed the pane. */
	openAtArrival(): void {
		const left = this.persistKey === null ? undefined : returnedPlaces.get()[this.persistKey];
		if (!this.docked || left?.set.dockOpen !== false) this.open();
	}

	/** Close a docked pane to its strip. A column closes by its minimize control, which the reader's address records. */
	close(): void {
		if (this.docked) this.#setDockClosed(true);
	}

	/** Pin the pane or unpin it, as its pin control does. */
	setPinned(pinned: boolean): void {
		this.setState({ pinned });
	}

	/** The parts of the pane's view that scroll, by the concern of the element that scrolls each. */
	readonly #parts = new Map<string, TScrolledPart>();
	/** How far a part is to be scrolled that the pane doesn't hold yet. */
	#awaited = new Map<string, number>();
	/** The control in the pane that last took the focus. */
	#focused: WeakRef<HTMLElement> | undefined;

	scrolls(name: string, part: TScrolledPart): () => void {
		this.#parts.set(name, part);
		const at = this.#awaited.get(name);
		if (at !== undefined && this.#awaited.delete(name)) part.put(at);
		return () => {
			if (this.#parts.get(name) === part) this.#parts.delete(name);
		};
	}

	/** What the pane requires of the page's authority. */
	readonly access = new PaneAccess(
		this,
		() => {
			const concern = this.#declarationOf(this.columnView)?.domainKey;
			return concern === undefined ? [] : stepsOpening(concern);
		},
		() => this.#showAccess(),
	);
	/** The steps the pane itself offers. */
	readonly #offered = new OfferedSteps(this, () => this);
	/** The load of the pane's view that the strip gave it. */
	#loading: Promise<unknown> = Promise.resolve();
	/** The wait for that load, which the pane states where its view will stand. */
	readonly #view = new LoadController(
		this,
		partRead("the code of this view", () => this.#loading),
	);

	awaitView(loading: Promise<unknown>): void {
		this.#loading = loading;
		void this.#view.run();
	}

	/** The declaration that names the element of `view`, where the catalog holds one. */
	#declarationOf(view: Element | undefined): ReturnType<ReturnType<typeof catalog>["uiOfComponent"]> {
		return view !== undefined && hasCatalog() ? catalog().uiOfComponent(view.localName) : undefined;
	}

	/** Opens the pane's details at what they state of its access, and moves the focus there. */
	#showAccess(): void {
		this.openWith(() => this.setState({ details: true }));
		void this.updateComplete.then(() => {
			const stated = this.renderRoot.querySelector<HTMLElement>(concernSelector({ concern: SHU_CONCERNS["pane-access"] }));
			if (stated === null) return;
			revealInDocument(stated, { behavior: "smooth", block: "nearest", inline: "nearest" });
			stated.focus({ preventScroll: true });
		});
	}

	/** The control that states how many of the pane's actions the page lacks, where it lacks one. */
	// U-DECISION: a collapsed pane keeps the mark, since its strip is one control wide, and a press on it opens the pane at its access.
	#lacksTpl(): TemplateResult | typeof nothing {
		const lacks = this.access.lacks();
		return lacks === 0 ? nothing : iconToggle({ concern: pageConcern("pane-access-lacks"), symbol: SYMBOLS.locked, title: paneLacksSaid(lacks), press: this.access.open });
	}

	/** Whether the pane, or its view at any depth, holds the focus. */
	get #holdsFocus(): boolean {
		const root = this.getRootNode();
		return (root instanceof ShadowRoot || root instanceof Document) && this.contains(root.activeElement);
	}

	get place(): TPanePlace {
		const parts = [...this.#parts].flatMap(([name, part]) => {
			const at = part.at();
			return at === undefined ? [] : [[name, at] as const];
		});
		return { set: this.captureSceneState(), scrolled: Object.fromEntries([...this.#awaited, ...parts]), focused: this.#holdsFocus };
	}

	// C-DECISION: a pane that stays open keeps its width and its other settings on Back and Forward, since the reader sees it and set them there. A pane that Back or
	// Forward opens again takes those it closed with, which its close control forgets for a pane opened anew.
	/** Returns the reader to `place`: how far they had scrolled each part, and the focus, at the control that last held it or, in a pane opened again, at its
	 *  title. A pane that `opens` takes what they had set of it. */
	#returnTo(place: TPanePlace, opens: boolean): void {
		if (opens) this.applySceneState(place.set);
		this.#awaited = new Map(Object.entries(place.scrolled));
		for (const [name, part] of [...this.#parts]) this.scrolls(name, part);
		if (!place.focused || this.#holdsFocus) return;
		void this.updateComplete.then(() => {
			const control = this.#focused?.deref();
			this.#returnsFocus = true;
			(control?.isConnected ? control : this.titleControl)?.focus({ preventScroll: true });
			this.#returnsFocus = false;
		});
	}

	/** Takes the reader's place in the pane as it opens and at each return of the page to an entry of its history. */
	#followReturns(): void {
		let opens = true;
		this.watchSignal(returnedPlaces, (places) => {
			const place = this.persistKey === null ? undefined : places[this.persistKey];
			if (place !== undefined) this.#returnTo(place, opens);
		});
		opens = false;
		this.autoListen(this, "focusin", (e) => {
			const [control] = e.composedPath();
			if (control instanceof HTMLElement) this.#focused = new WeakRef(control);
		});
	}

	protected override onConnected(): void {
		this.#followReturns();
		this.#reflectLayout(); // persisted width/minimized restored just before this, reflect synchronously so the strip's addPane sees the attributes
		this.autoListen(this, "pointerdown", this.onPanePress, { capture: true });
		this.autoListen(this, PRESS_RELEASE, this.onPaneRelease, { capture: true });
		this.autoListen(this, "focus", this.onPaneFocus);
		this.autoListen(this, "click", this.onPaneClick);
		this.watchSignal(pageDrawer, () => this.requestUpdate());
		this.watchSignal(columnActionsPane, () => this.requestUpdate());
		for (const change of [SHU_EVENT.STATE_CHANGE, SHU_EVENT.CONTEXT_CHANGE]) this.autoListen(this, change, (e) => e.target === this.columnView && this.requestUpdate());
		// One affordance per column offers the ask and annotate at a passage a reader selects in it, whichever of the column's views
		// holds the text: what each acts on is the record the passage is of, so a column shows the offers by showing a record rather
		// than by wiring controls of its own.
		const offers = new ShuSelectionOffers();
		offers.column = this;
		this.renderRoot.appendChild(offers);
	}

	protected override onDisconnected(): void {
		this.#stopResize?.(); // a pane closed mid-drag would otherwise keep reading the pointer
		this.#stopResize = null;
	}

	protected override onAttributeChanged(name: string): void {
		if (name === SHU_ATTR.IS_LAST || name === SHU_ATTR.GROWS || name === SHU_ATTR.DATA_MAXIMIZED) this.#reflectLayout();
	}

	/** Single writer of layout-derived DOM: the data-minimized attribute mirrors state for CSS and the strip's queries; collapsed is the union of user-minimize and accordion collapse; inline flex from #applyFlex. */
	#reflectLayout(): void {
		this.toggleAttribute(SHU_ATTR.DATA_MINIMIZED, this.state.minimized);
		this.toggleAttribute(SHU_ATTR.COLLAPSED, this.state.minimized || this.#accordionCollapsed || (this.docked && this.#dockClosed));
		this.#applyFlex();
		this.requestUpdate(); // the template renders either the default slot or the spine slot, so it follows this
	}

	/** Inline flex computed from full state: one writer, so a path can't leave a stale width. Maximized fills the
	 * strip; collapsed defers to the :host([collapsed]) CSS; the pane the strip marked as growing takes the remaining
	 * width (its stored width stays put and reapplies when it stops growing); otherwise an explicit user width is
	 * fixed; default shares the strip via :host { flex: 1 }. */
	#applyFlex(): void {
		const w = this.state.width;
		if (this.docked) this.style.flex = "";
		else if (this.state.maximized) this.style.flex = "1";
		else if (this.isCollapsed || w === undefined || this.hasAttribute(SHU_ATTR.GROWS)) this.style.flex = "";
		// Capped at what the strip can give while the other panes keep a usable minimum, so a share restored into a
		// narrower strip cannot crush them and push this pane's resize handle off screen.
		else this.style.flex = `0 0 ${(Math.min(w, this.#maxShare()) * 100).toFixed(3)}%`;
	}

	/** A dragged pixel width as a share of the strip in which it was dragged. */
	#asShare(px: number): number {
		const strip = this.#stripWidth();
		if (!strip) throw new Error("<shu-column-pane> was resized while its strip has no width, so its new width can't be worked out as a share of the strip");
		return px / strip;
	}

	/** The largest share this pane can render at: the strip minus the minimum footprint the other panes need. */
	#maxShare(): number {
		const strip = this.#stripWidth();
		return strip ? this.#maxResizeWidth() / strip : 1;
	}

	/** Toggle active state. Reflects to the `[active]` host attribute so the `:host([active])` CSS rules apply without re-rendering, and dispatches `VIEW_ACTIVE` to the slotted child so it can adjust selection/update behavior. */
	setActive(active: boolean): void {
		if (this.state.active === active) return;
		const view = this.hostedView;
		if (!active && view?.isTapActionApplied(TapActionSchema.enum.settings)) view.applyTapAction(TapActionSchema.enum.settings);
		this.setState({ active }); // the `active` attribute reflects automatically (bidirectional attributeFields), driving :host([active]) CSS
	}

	/** Set the user-resized width as this pane's share of the strip (0..1), persisted. Undefined = auto (flex: 1).
	 *  A share, not pixels: the one unit the pane keeps, so a width outlives the window in which it was set. Pixels exist
	 *  only in the drag, which measures the strip and divides. */
	setWidth(share: number | undefined): void {
		this.setState({ width: share === undefined ? undefined : Math.min(1, Math.max(share, 0.01)) });
		this.#reflectLayout();
	}

	#stripWidth(): number {
		return this.parentElement?.clientWidth ?? 0;
	}

	/** The width to count as fixed in strip layout math, in pixels: the user's explicit share of the current strip,
	 *  except a growing or maximized pane, which always renders flexible (the stored share stays put for when it isn't).
	 *  The same two the flex is derived from, so what the strip counts and what the pane renders cannot differ. */
	get fixedWidth(): number | undefined {
		if (this.hasAttribute(SHU_ATTR.GROWS) || this.state.maximized) return undefined;
		const share = this.state.width;
		return share === undefined ? undefined : Math.round(share * this.#stripWidth());
	}

	/** Accordion auto-collapse (strip layout only). User minimize calls setMinimized. */
	setCollapsed(collapsed: boolean): void {
		this.#accordionCollapsed = collapsed;
		this.#reflectLayout();
	}

	get isCollapsed(): boolean {
		return this.hasAttribute(SHU_ATTR.COLLAPSED);
	}

	/** User-minimize (persisted). The one path that owns the minimize state, clicks, hash flags, and restores all land here. */
	setMinimized(minimized: boolean): void {
		if (this.state.minimized === minimized) return;
		this.setState({ minimized });
		this.#reflectLayout();
	}

	/** The pane's view, where it is a ShuElement, which takes copy, graph and settings where it supports them, and among whose items the column's keys move. */
	override get hostedView(): TAnyShuElement | undefined {
		const view = this.columnView;
		return view instanceof ShuElement ? view : undefined;
	}

	/** The tap actions of the pane itself: close where the pane is closable, position where it isn't the index pane, and inspect, which shows its view's
	 *  details and the control that explains what it presents. */
	protected override tapActions(): TTapActions {
		return {
			...(this.state.closable && { close: { applied: () => false, apply: this.onClose } }),
			// A pane the strip's accordion collapses opens, and a minimized or docked pane toggles its minimize, which the address follows.
			minimize: { applied: () => this.isCollapsed, apply: () => (this.isCollapsed && !this.state.minimized && !this.docked ? this.open() : this.onMinimize()) },
			maximize: { applied: () => this.state.maximized, apply: this.onMaximize },
			pin: { applied: () => this.state.pinned, apply: this.onPin },
			inspect: { applied: () => this.state.details, apply: () => this.openWith(() => this.setState({ details: !this.state.details })) },
			...(this.state.columnType !== INDEX_PANE_KEY && { position: { applied: () => this.docked, apply: this.onDock } }),
		};
	}

	/** Opens the pane and applies `change`. */
	private openWith(change: () => void): void {
		this.open();
		change();
	}

	private onMinimize = (): void => {
		if (this.docked) return this.#setDockClosed(!this.#dockClosed);
		const minimize = !this.state.minimized;
		this.setMinimized(minimize);
		this.dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_MINIMIZE, { detail: { minimized: minimize }, bubbles: true, composed: true }));
	};

	/** The one path that owns the maximize state: the button and a resize both call it, so the strip always receives
	 *  the change and a caller can't set the attribute without announcing it. The page's route states maximize, not the
	 *  persisted fields. */
	setMaximized(maximized: boolean): void {
		if (maximized === this.state.maximized) return;
		this.setState({ maximized });
		this.requestUpdate();
		this.dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_MAXIMIZE, { detail: { maximized }, bubbles: true, composed: true }));
	}

	/** Maximizing shows the pane's view, so a collapsed pane opens as it maximizes. */
	private onMaximize = (): void => {
		const maximize = !this.state.maximized;
		if (maximize) this.open();
		this.setMaximized(maximize);
	};

	/** Dock the pane, open, or return it to the strip, and announce it to the strip and the address. */
	private onDock = (): void => {
		const docked = !this.docked;
		this.setDocked(docked, true);
		this.dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_DOCK, { detail: { docked }, bubbles: true, composed: true }));
	};

	private onPin = (): void => {
		this.setState({ pinned: !this.state.pinned }); // the `pinned` attribute (read by the pane strip's prune) reflects automatically
	};

	/** Closing is the reader dismissing this column, so its remembered width, minimize and pin go with it: a column
	 *  opened again at the same identity is a new one, and would otherwise arrive still pinned (or still minimized) from
	 *  a column the reader had closed. A pane removed by a prune or a reload keeps what it persisted, which is the purpose of persisting it. */
	private onClose = (): void => {
		this.forgetPersisted();
		this.dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_CLOSE, { bubbles: true, composed: true }));
	};

	/** Whether a press began in the pane, which its release activates. */
	#pressed = false;
	/** Whether the page is returning the focus to the pane. */
	#returnsFocus = false;

	// Activate on a press ANYWHERE in the pane, in the CAPTURE phase (bound in onConnected) so it fires before any
	// slotted content (entity links, graph nodes) can stopPropagation and stop the activation, clicking the column
	// body focuses it, not just the empty chrome.
	// U-DECISION: a press activates the pane at its release, once its pointerup has its target, and so does the focus a press gives a
	// pane that takes a primed tap action. The active pane takes a wider
	// share of the strip, so an activation at the pointerdown moved the columns under the pointer and its pointerup landed in
	// another element, and the browser dropped the press's click.
	private onPanePress = (): void => {
		this.#pressed = true;
		// A press that ends outside the pane, or that the browser cancels, ends here, after the pane's own release has read it.
		const ended = (): void => {
			this.#pressed = false;
			for (const type of PRESS_ENDS) window.removeEventListener(type, ended);
		};
		for (const type of PRESS_ENDS) window.addEventListener(type, ended);
	};

	/** A focus the keyboard moves activates the pane at once. A press focuses a pane that takes a primed tap action, and its release
	 *  activates it. A focus the page returns leaves the active pane as the address states it. */
	private onPaneFocus = (): void => {
		if (!this.#pressed && !this.#returnsFocus) this.onPaneActivate();
	};

	private onPaneRelease = (): void => {
		if (!this.#pressed) return;
		this.#pressed = false;
		this.onPaneActivate();
	};

	private onPaneActivate = (): void => {
		if (!this.activates) return;
		if (!this.state.active) this.dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_ACTIVATE, { bubbles: true, composed: true }));
	};

	/** The column's keyboard stop: its title, a control that opens a collapsed column. The pane itself isn't focusable, so a press
	 *  on its content leaves the keyboard's order starting where the reader pressed. */
	get titleControl(): HTMLButtonElement | null {
		return this.renderRoot.querySelector(`.${CLASS.LABEL}`);
	}

	private onTitlePress = (): void => {
		if (this.isCollapsed) this.open();
	};

	/** The steps on what its view shows, and where it shows one record, the entry of the unification the record is or reaches, whose column plans the paths to it. */
	override columnActions(): TColumnAction[] {
		const steps = this.#stepActions();
		const record = this.#shownRecord();
		if (record === undefined) return steps;
		return [
			...steps,
			{
				concern: pageConcern("entity-plan"),
				label: PLAN_A_PATH_SAID,
				title: "Show the record's verdict and the steps that reach it",
				asks: STEP_ASKS.read,
				offered: this.#offered.named(RPC_METHOD.SHOW_UNIFICATION),
				act: () => requestPaneFrom(this, { paneType: "path", plan: recordCriterionAddress(record) }, false),
			},
		];
	}

	/** The one record the pane's view shows, or undefined where it shows none or more than one. */
	#shownRecord(): TIndividualAddress | undefined {
		const view = this.columnView;
		const [subject, another] = view instanceof ShuElement ? (view.paneSubject() ?? []) : [];
		return subject?.kind === DENOTES.individual && another === undefined ? subject : undefined;
	}

	/** The steps its view offers, else the steps of the one record the view shows, by the links the view read with it. */
	#stepActions(): TColumnAction[] {
		const view = this.columnView;
		if (!(view instanceof ShuElement)) return [];
		const offered = view.columnActions();
		if (offered !== undefined) return offered;
		const steps = this.renderRoot.querySelector<ShuRecordSteps>(SHU_TAG.RECORD_STEPS);
		if (steps === null) return [];
		const record = view.subjectRecord();
		steps.links = record === undefined ? undefined : callsAmongLinksOf(record);
		return steps.offers();
	}

	/** The form and the outcome of the steps the pane offers on the one record its view shows, for a view that doesn't offer its record's steps itself. */
	private recordStepsTpl(view: Element | undefined): TemplateResult | typeof nothing {
		if (!(view instanceof ShuElement) || view.columnActions() !== undefined) return nothing;
		const subject = this.#shownRecord();
		if (subject === undefined) return nothing;
		return html`<shu-record-steps class="bounded-details" label=${subject.persistedAs} record-id=${subject.id}></shu-record-steps>`;
	}

	/** What the pane shows of its view's declaration while it shows its details. */
	private declarationDetails(view: Element | undefined): TemplateResult | typeof nothing {
		if (view === undefined || !this.state.details) return nothing;
		const declaration = this.#declarationOf(view);
		const ui = declaration?.ui;
		const subjects = view instanceof ShuElement ? view.paneSubject() : undefined;
		const typeNames = subjects?.map(({ persistedAs }) => persistedAs);
		const types = typeNames === undefined ? undefined : [...new Set(typeNames)];
		return html`<section class="pane-declaration bounded-details" ${labelledAs("Details")} data-concern=${SHU_CONCERNS["pane-declaration"]}>
			<dl>
				<dt>Tag</dt><dd data-concern=${SHU_CONCERNS["pane-declaration-tag"]}><code>${view.localName}</code></dd>
				${typeof ui?.summary === "string" ? html`<dt>Title</dt><dd data-concern=${SHU_CONCERNS["pane-declaration-title"]}>${ui.summary}</dd>` : nothing}
				${typeof ui?.description === "string" ? html`<dt>Description</dt><dd data-concern=${SHU_CONCERNS["pane-declaration-description"]}>${describedTpl({ description: ui.description })}</dd>` : nothing}
				${declaration ? html`<dt>Concern</dt><dd data-concern=${SHU_CONCERNS["pane-declaration-concern"]}>${domainRef(declaration.domainKey)}</dd>` : nothing}
				${types !== undefined && types.length > 0 ? html`<dt>Type</dt><dd>${types.map((type, i) => html`${i ? ", " : ""}${domainRef(DomainKeySchema.parse(type), i === 0 ? pageConcern("pane-declaration-type") : undefined)}`)}</dd>` : nothing}
				${typeof ui?.js === "string" ? html`<dt>Component</dt><dd><span>Source: </span>${originLink(ui.js, pageConcern("pane-component-source"))}</dd>` : nothing}
				${declaration?.source ? html`<dt>Declaration</dt><dd>${sourceRef(declaration.source, pageConcern("pane-declaration-source"))}</dd>` : nothing}
				${paneAccessTpl(this.access)}
				${view instanceof ShuElement ? this.viewInspection(view) : nothing}
				${view instanceof ShuElement ? this.statesRow(view) : nothing}
			</dl>
		</section>`;
	}

	/** The states the view states of its record, in a row of the details list as every other entry is, so the list's label column holds only labels. */
	private statesRow(view: ShuElement<z.ZodObject>): TemplateResult | typeof nothing {
		const states = view.inspectionStates();
		return states === null ? nothing : html`<dt>States</dt><dd data-concern=${SHU_CONCERNS["pane-declaration-states"]}>${states}</dd>`;
	}

	/** The view's summary as opening its disclosure read it: undefined until it is read, and null for a view that doesn't summarize. */
	#summary: TLinkedData | null | undefined = undefined;

	/** What the pane's view states of itself (review X6): its state's schema and its summary, each closed until the reader opens it,
	 *  and a control that explains the records it presents in the logic view, where it presents them (L2). The summary is read as its
	 *  disclosure opens, as a turn reads it on demand, never on a render. */
	private viewInspection(view: ShuElement<z.ZodObject>): TemplateResult {
		const explains = view.presents().length > 0 ? this.#offered.named(RPC_METHOD.SHOW_AXIOMS) : undefined;
		const summary = this.#summary;
		const readSummary = (open: boolean): void => {
			if (!open || summary !== undefined) return;
			this.#summary = view.summarizeForContext();
			this.requestUpdate();
		};
		const read = summary === undefined ? html`` : summary === null ? html`${NO_SUMMARY}` : jsonTpl(summary);
		// U-DECISION: the pane holds the Schema disclosure's open state among its persisted fields, as it holds its details. The
		// Summary disclosure isn't persisted: its content is a read taken as it opens, and a reload reads it again on the next opening.
		const onSchemaToggle = (schemaOpen: boolean): void => this.setState({ schemaOpen });
		return html`<dt>Schema</dt><dd>${disclosure("fields", jsonTpl(view.stateSchema()), this.state.schemaOpen, { onToggle: onSchemaToggle, concern: pageConcern("pane-declaration-schema") })}</dd>
			<dt>Summary</dt><dd>${disclosure("linked data", read, summary !== undefined, { onToggle: readSummary, concern: pageConcern("pane-declaration-summary") })}</dd>
			${explains === undefined ? nothing : html`<dt>${LOGIC_VIEW.name}</dt><dd><button type="button" data-concern=${SHU_CONCERNS["pane-declaration-explain"]} ${stepControl(explains, { title: "Show the axioms of what the view presents" }, () => view.explain())}>${LOGIC_VIEW.explain}</button></dd>`}`;
	}

	/** A control the pane's view offers, which takes its own clicks. The rest of the strip opens the pane. */
	private static readonly VIEW_CONTROL = "button, input, select, textarea, a[href], [role='button'], [contenteditable]";

	/** Opens a collapsed pane on a press anywhere on its strip: its spine, or the strip around it. Its title is its own control, which opens it.
	 *
	 *  Two presses leave it collapsed. A control the view offers takes its own press. The spine of a column that renders a
	 *  narrow form of ITSELF takes its presses too, since that spine is the view's own control surface: the log's rail
	 *  moves through actuality, and opening the column would replace the rail with the rows. Such a column opens from its
	 *  header. */
	private onPaneClick = (e: Event): void => {
		if (!this.isCollapsed) return;
		const path = e.composedPath();
		if (path.some((node) => node instanceof Element && node.matches(ShuColumnPane.VIEW_CONTROL))) return;
		const header = this.renderRoot.querySelector(`.${CLASS.HEADER}`);
		if (this.#ownSpineColumn && !(header && path.includes(header))) return;
		this.open();
	};

	private onSlotChange = (e: Event): void => {
		// A spine view holds its render while the page doesn't show it (ShuElement.shouldUpdate). The spine slot taking it is
		// the moment it becomes visible, so the pane requests its update for everything it received and didn't render.
		const slot = e.target as HTMLSlotElement;
		if (slot.name === SPINE_SLOT) for (const view of slot.assignedElements()) (view as Element & { requestUpdate?: () => void }).requestUpdate?.();
		this.requestUpdate();
	};

	/** The widest this pane can render: the strip minus the minimum footprint the other panes need. Past this the strip
	 *  would overflow and the stored width would outrun what's shown: the drag keeps "growing" a width the
	 *  layout can't display, then feels dead on the way back until the excess unwinds. Clamping here keeps the handle
	 *  tracking the cursor. A collapsed/minimized sibling only needs its current sliver; any other needs a usable min. */
	#maxResizeWidth(): number {
		const strip = this.parentElement;
		if (!strip) return Number.POSITIVE_INFINITY;
		let othersMin = 0;
		for (const sib of Array.from(strip.children)) {
			if (sib === this || sib.hasAttribute(SHU_ATTR.DOCKED)) continue;
			othersMin += sib.hasAttribute(SHU_ATTR.COLLAPSED) || sib.hasAttribute(SHU_ATTR.DATA_MINIMIZED) ? (sib as HTMLElement).offsetWidth : MIN_RESIZED_WIDTH;
		}
		return Math.max(MIN_RESIZED_WIDTH, strip.clientWidth - othersMin);
	}

	/** A resize in flight, so a pane that goes away mid-drag takes its drag with it. */
	#stopResize: (() => void) | null = null;

	/** The right edge resizes the pane. Where its view scrolls on a rail, the edge is that rail too: the first movement's axis
	 *  chooses resizing or seeking, and a press that doesn't move seeks where it is. */
	private onResizeDown = (e: PointerEvent): void => {
		if (this.docked) {
			this.setMaximized(false);
			return this.#dock.onResizeDown(e);
		}
		e.preventDefault();
		e.stopPropagation();
		const handle = e.currentTarget as HTMLElement;
		const scrollbar = this.#findScrollbar(this);
		const { clientX: startX, clientY: startY } = e;
		const startWidth = this.offsetWidth;
		const maxWidth = this.#maxResizeWidth();
		let axis: TEdgeDrag | null = null;
		const choose = (chosen: TEdgeDrag): void => {
			axis = chosen;
			if (chosen === EDGE_DRAG.SEEK) return;
			this.setMaximized(false);
			handle.classList.add(CLASS.DRAGGING);
		};
		if (scrollbar === null) choose(EDGE_DRAG.RESIZE);
		this.#stopResize = startPointerDrag(e, {
			onMove: (move) => {
				const dx = move.clientX - startX;
				const dy = move.clientY - startY;
				if (axis === null) {
					if (Math.max(Math.abs(dx), Math.abs(dy)) < DRAG_THRESHOLD_PX) return;
					choose(Math.abs(dx) > Math.abs(dy) ? EDGE_DRAG.RESIZE : EDGE_DRAG.SEEK);
				}
				if (axis === EDGE_DRAG.SEEK) scrollbar?.seekAt(move.clientY);
				else this.setWidth(this.#asShare(Math.min(maxWidth, Math.max(MIN_RESIZED_WIDTH, startWidth + dx))));
			},
			onEnd: () => {
				this.#stopResize = null;
				handle.classList.remove(CLASS.DRAGGING);
				if (axis === null) scrollbar?.seekAt(startY);
				if (axis === EDGE_DRAG.RESIZE) this.dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_RESIZE, { detail: { width: this.state.width }, bubbles: true, composed: true }));
			},
		});
	};

	/** The rail of a virtualized view within this pane, through the shadow roots of the views that hold it. */
	#findScrollbar(root: ParentNode): ShuScrollbar | null {
		return queryComposed(root, SHU_TAG.SCROLLBAR) as ShuScrollbar | null;
	}

	/** Whether acting in this pane makes it the active pane, as its view declares. */
	get activates(): boolean {
		return (this.columnView?.constructor as { activates?: boolean } | undefined)?.activates !== false;
	}

	/** Whether the title bar shows its view's controls: while the pane is active, or always where it never takes activation. */
	get showsViewControls(): boolean {
		return this.state.active || !this.activates;
	}

	/** The column's own view: the first child that is not its spine view. `controls` and the context summary both mean
	 *  this one, so the spine view doesn't provide either when a column declares one. */
	get columnView(): Element | undefined {
		return Array.from(this.children).find((child) => child.getAttribute("slot") !== SPINE_SLOT);
	}

	/** Whether this column's spine is a narrow form of ITSELF, declared by the column's own class. */
	get #ownSpineColumn(): boolean {
		return !!(this.columnView?.constructor as { rendersOwnSpine?: boolean } | undefined)?.rendersOwnSpine;
	}

	render(): TemplateResult {
		const { label, columnType } = this.state;
		const collapsed = this.isCollapsed;
		// A column whose spine is a narrow form of itself keeps being rendered while collapsed, and is marked as
		// serving as the spine so it can render only what fits the strip. Everything else is swapped for the view
		// mounted in the spine slot.
		const view = this.columnView;
		// The header lists its actions apart from this render, so the pane states here the step one of them calls.
		if (this.#shownRecord() !== undefined) this.#offered.named(RPC_METHOD.SHOW_UNIFICATION);
		// U-DECISION: a pane that shows a record states the step its annotate control calls before a person selects a passage. Stated at the selection, its entry would
		// move the text under the pointer.
		if (view instanceof ShuElement && view.presents().length > 0) this.#offered.named(ANNOTATES_A_PASSAGE);
		const ownSpine = collapsed && this.#ownSpineColumn;
		view?.toggleAttribute(SHU_ATTR.SPINE, ownSpine);
		// The view reads the axis it lies along. A docked pane's spine runs along the width.
		view?.toggleAttribute(SHU_ATTR.DOCKED, this.docked);
		// The view adds what it states of its subject while the pane shows its details, and renders again where that changed.
		if (view !== undefined && view.hasAttribute(SHU_ATTR.SHOW_DETAILS) !== this.state.details) {
			view.toggleAttribute(SHU_ATTR.SHOW_DETAILS, this.state.details);
			if (view instanceof ShuElement) view.requestUpdate();
		}
		const hasSpine = ownSpine || Array.from(this.children).some((child) => child.getAttribute("slot") === SPINE_SLOT);
		this.toggleAttribute(SHU_ATTR.HAS_SPINE, hasSpine);
		// A pane is a region named by its label, which a reader's assistive technology lists, and the active pane is the current one.
		// Its page target names it by its address id, which is a view pane's tag and is unique among the panes, and the index pane,
		// which the address leaves out, by its type.
		setAccessible(this, { role: "region" });
		this.dataset.concern = SHU_CONCERNS.pane;
		this.dataset.concernKey = this.dataset.columnKey ?? columnType;
		const controlsActive = !!this.columnView?.hasAttribute(SHU_ATTR.SHOW_CONTROLS);
		this.toggleAttribute(SHU_ATTR.DATA_CONTROLS_ON, controlsActive);
		// The title's tooltip states each state the pane holds where it stands, and its expanded state whether the pane is open.
		const stateTitle = paneStateTitle(
			label,
			PANE_STATE_ACTIONS.filter((action) => this.isTapActionApplied(action)),
		);
		// The head links to the type of the records the pane shows, so a reader reaches the type from any record's column.
		const type = this.dataset.columnKey === undefined ? undefined : paneTypeOf(this.dataset.columnKey);
		const spine = html`<div class=${CLASS.SPINE} data-concern=${SHU_CONCERNS["pane-spine"]}>
			<slot name=${ownSpine ? "" : SPINE_SLOT} @slotchange=${this.onSlotChange}></slot>
		</div>`;
		return html`
			<div class=${CLASS.HEADER} data-concern=${columnType !== "query" ? SHU_CONCERNS["browser-column"] : nothing}>
				${
					this.showsViewControls
						? html`<span class="column-actions" data-tap-toolbar data-concern=${this.state.active ? SHU_CONCERNS["active-pane-controls"] : nothing}>${iconToggle({
								concern: pageConcern("pane-actions"),
								symbol: SHU_SYMBOLS.columnActions,
								expanded: pageDrawer.get() === PAGE_DRAWER.COLUMN_ACTIONS && columnActionsPane.get() === paneKeyOf(this),
								press: () => {
									const key = paneKeyOf(this);
									if (pageDrawer.get() === PAGE_DRAWER.COLUMN_ACTIONS && columnActionsPane.get() === key) pageDrawer.set(null);
									else {
										columnActionsPane.set(key);
										pageDrawer.set(PAGE_DRAWER.COLUMN_ACTIONS);
									}
								},
							})}</span>`
						: nothing
				}
				<button type="button" class="text ${CLASS.LABEL}" data-concern=${SHU_CONCERNS["pane-label"]} ${controlState(ARIA_PARTS.expanded, !collapsed)}
					title=${stateTitle} @click=${this.onTitlePress}>${type === undefined || this.dataset.columnKey === undefined ? nothing : graphMarkTpl(type === label ? MARK_SHAPE.type : MARK_SHAPE.record, type)}${paneTitleTpl(label, columnType)}</button>
				${type === undefined || type === label ? nothing : typeRef(type)}
				${this.#lacksTpl()}
				${this.showsViewControls ? this.renderTapUndoButtons() : nothing}
			</div>
			${collapsed ? spine : html`<div class=${CLASS.CONTENT}>${this.declarationDetails(view)}${this.recordStepsTpl(view)}${view === undefined && !this.#view.pending ? loadTpl(this.#view, html`Loading the view of ${label}`, () => nothing) : nothing}<slot @slotchange=${this.onSlotChange}></slot></div>`}
			<div class=${CLASS.RESIZE} @pointerdown=${this.onResizeDown}></div>
		`;
	}
}

defineElement(SHU_TAG.COLUMN_PANE, ShuColumnPane);
