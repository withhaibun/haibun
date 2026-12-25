/**
 * <shu-column-strip>: Horizontal scrolling container for column panes.
 * Manages pane insertion/removal via DOM API (NOT innerHTML).
 * Publishes the panes it holds as the `stripPanes` signal.
 * Which panes are open is the pane machine's (`page/machines/panes.ts`), and the page's route states it; per-pane width/minimize
 * persistence is owned by the panes themselves (ShuElement.persistFields).
 */
import { html, css, unsafeCSS, type TemplateResult } from "lit";
import { ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import { ACTIVE_PANE_SHARES, SHU_EVENT, SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { activePane, stripPanes } from "../controllers/page-cell-controller.js";
import { shuBaseStyles, WRAPPED_COLUMNS_QUERY } from "./styles.js";
import type { ShuColumnPane } from "./shu-column-pane.js";
import { revealInDocument } from "./reveal.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { paneKeyOf } from "../derivations/pane-kinds.js";
import { ObserverController } from "../controllers/observer-controller.js";

type PaneEl = ShuColumnPane & HTMLElement;

/** Layout snapshot taken when a pane maximizes; restored on un-maximize. Flex is derived state (the pane recomputes it), so only display and accordion collapse are stashed. */
type SavedPaneState = { accordionCollapsed: boolean; inlineDisplay: string };
const HIDDEN_DISPLAY = "none";
const SCROLL_BEHAVIOR = "smooth";
const NEAREST = "nearest";
/** The keys the strip reads, as a KeyboardEvent names them. */
const KEY = { LEFT: "ArrowLeft", RIGHT: "ArrowRight", UP: "ArrowUp", DOWN: "ArrowDown", ENTER: "Enter", ESCAPE: "Escape" } as const;
/** The keys that move among a column's items. */
const ITEM_KEYS: ReadonlySet<string> = new Set([KEY.UP, KEY.DOWN, "Home", "End"]);

/** Gives `reached` the column's one tab stop among `items`, and focuses it. */
function rove(items: readonly HTMLElement[], reached: HTMLElement): void {
	for (const item of items) item.tabIndex = item === reached ? 0 : -1;
	reached.focus({ preventScroll: true });
	revealInDocument(reached, { block: NEAREST, inline: NEAREST, behavior: "auto" });
}

export class ShuColumnStrip extends ShuElement<typeof EmptyStateSchema> {
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		// The strip uses the browser's default scrollbar behaviour: the horizontal scrollbar only appears when the panes overflow
		// (rare: the accordion flex-shares them to fit). The strip doesn't reserve a gutter, so a scrollbar track never spans the
		// columns when the panes don't overflow.
		css`
		:host { display: flex; flex: 1; min-height: 0; overflow-x: auto; overflow-y: hidden; background: var(--shu-border); }
		::slotted(shu-column-pane) { background: var(--shu-bg); }
		@media ${unsafeCSS(WRAPPED_COLUMNS_QUERY)} {
			:host { flex-wrap: wrap; align-content: stretch; overflow-y: auto; }
			/* The open index stands above the columns. Collapsed, it is a spine beside them, at their height. */
			::slotted([column-type="query"]:not([collapsed])) { flex: 0 0 100%; order: 0; height: 40vh; height: 40dvh; max-height: 75vh; max-height: 75dvh; }
			::slotted([column-type="query"].query-alone) { height: 100%; max-height: none; }
			::slotted(:not([column-type="query"])) { order: 1; flex: 1 1 200px; min-width: 200px; }
			/* C-DECISION: a wrapped column takes the window's height under the index, or more where the strip has it free, and its content's height is
			   left out. A view that fills its pane, as the graph's scene does, has a height to fill, and a longer view scrolls in its pane as it does in
			   a wide window. A column as tall as its content would scroll the strip in its place, so a reader's place in it is lost as the window
			   narrows, and a record that takes in its fields moves the columns after it out of the window. A maximized column takes the strip. A docked
			   pane keeps its own height. */
			::slotted(:not([column-type="query"]):not([docked])) { contain: size; min-height: 60vh; min-height: 60dvh; }
			::slotted([data-maximized]:not([docked])) { height: 100%; }
		}
	`,
	];

	private savedLayout: Map<PaneEl, SavedPaneState> | null = null;
	readonly #observers = new ObserverController(this);
	/** The strip's width, and whether its columns wrapped, as they were last laid out. */
	#laidOut = { width: 0, wraps: false };

	constructor() {
		super(EmptyStateSchema);
	}

	protected override onConnected(): void {
		this.autoListen(this, SHU_EVENT.COLUMN_CLOSE, this.handlePaneClose as EventListener);
		this.autoListen(this, SHU_EVENT.COLUMN_ACTIVATE, this.handlePaneActivate as EventListener);
		this.autoListen(this, SHU_EVENT.COLUMN_EXPAND, this.handlePaneExpand as EventListener);
		this.autoListen(this, SHU_EVENT.COLUMN_MAXIMIZE, this.handlePaneMaximize as EventListener);
		this.autoListen(this, SHU_EVENT.COLUMN_MINIMIZE, this.handlePaneMinimize as EventListener);
		this.autoListen(this, SHU_EVENT.COLUMN_DOCK, this.handlePaneDock);
		this.autoListen(this, "keydown", this.onKey);
		this.autoListen(this, "pointerdown", () => (this.#focusOpened = false));
		// A pane titled anew, as a record's pane once its record is read, is stated to the breadcrumb.
		this.#observers.attributes(this, ["label"], true, () => this.publishPanes());
		this.#observers.resizes(this, () => this.#resized());
		// The active pane is the `activePane` signal; repaint the DOM active state whenever it changes (a click, a
		// restore, an open). Pane add/remove also repaints (see addPane/removePane), so a restore naming a not-yet-open
		// pane lands the moment that pane attaches.
		this.watchSignal(activePane, () => this.applyActive());
		this.updateQueryAlone();
		this.updateEdges();
	}

	/** Get all child panes. */
	get panes(): PaneEl[] {
		return Array.from(this.querySelectorAll("shu-column-pane")) as PaneEl[];
	}

	/** The panes laid out as columns: every pane but a docked one, which stands along the bottom of the app. */
	get columns(): PaneEl[] {
		return this.panes.filter((pane) => !pane.docked);
	}

	/** The columns the keyboard moves among: expanded, shown, and taking activation. */
	#keyColumns(): PaneEl[] {
		return this.columns.filter((pane) => pane.activates && !pane.isCollapsed && !pane.hidden && pane.style.display !== HIDDEN_DISPLAY);
	}

	/**
	 * The column strip's keys (review A3), on a column's title or one of its view's items: Left and Right move between the columns'
	 * titles, Down from a title enters its items, Up, Down, Home and End move among them, Up from the first returns to the title, Enter
	 * on an item follows its link and focuses the column it opens, and Escape closes the newest column. A key with a modifier, during
	 * composition, or in a control an item holds keeps its own handling.
	 */
	private onKey = (event: Event): void => {
		this.#focusOpened = false;
		if (!(event instanceof KeyboardEvent) || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		const pressed = event.composedPath()[0];
		if (!(pressed instanceof HTMLElement)) return;
		const columns = this.#keyColumns();
		const titled = columns.findIndex((pane) => pane.titleControl === pressed);
		const column = titled >= 0 ? columns[titled] : columns.find((pane) => event.composedPath().includes(pane));
		const view = column?.hostedView;
		const items = view === undefined ? [] : view.items();
		if (column === undefined || (titled < 0 && !items.includes(pressed))) return;
		if (event.key === KEY.ESCAPE) {
			event.preventDefault();
			this.dispatchEvent(new CustomEvent(SHU_EVENT.PANE_DISMISS_NEWEST, { bubbles: true, composed: true }));
		} else if (titled >= 0) this.#fromTitle(event, columns, titled, items);
		else if (event.key === KEY.ENTER) this.#focusOpened = true;
		else if (event.key === KEY.UP && items.indexOf(pressed) === 0) {
			event.preventDefault();
			column.titleControl?.focus();
		} else this.#moveItem(event, column, pressed);
	};

	/** Left and Right from a column's title move to the title beside it; Down enters the column's items at the one it holds. */
	#fromTitle(event: KeyboardEvent, columns: PaneEl[], titled: number, items: readonly HTMLElement[]): void {
		const direction = event.key === KEY.RIGHT ? 1 : event.key === KEY.LEFT ? -1 : 0;
		if (direction !== 0) {
			const target = columns[titled + direction];
			if (target === undefined) return;
			event.preventDefault();
			this.focusColumn(target);
		} else if (event.key === KEY.DOWN && items.length > 0) {
			event.preventDefault();
			rove(items, items.find((item) => item.tabIndex === 0) ?? itemAt(items, 0));
		}
	}

	/** Moves among a column's items by the key, through its view, which draws an item it moves to that isn't drawn. */
	#moveItem(event: KeyboardEvent, column: PaneEl, pressed: HTMLElement): void {
		const view = column.hostedView;
		if (view === undefined || !ITEM_KEYS.has(event.key)) return;
		event.preventDefault();
		void view.itemAfterKey(pressed, event.key).then((reached) => {
			if (reached !== undefined) rove(view.items(), reached);
		});
	}

	/** Makes `pane` the active column and focuses its title, revealing it. */
	focusColumn(pane: PaneEl): void {
		activePane.set(paneKeyOf(pane));
		pane.titleControl?.focus();
		revealInDocument(pane, { behavior: SCROLL_BEHAVIOR, block: NEAREST, inline: NEAREST });
	}

	/** Whether the next pane added was opened by Enter on an item, so the strip focuses it. A later key or press ends that. */
	#focusOpened = false;

	/** Add a new pane (appends at end). A pane arriving minimized, pre-marked by the pane strip or restored from its persisted state on attach, never takes activation or scroll. */
	addPane(pane: PaneEl): void {
		this.appendChild(pane);
		const minimized = pane.hasAttribute(SHU_ATTR.DATA_MINIMIZED);
		this.ensureActive();
		this.applyActive(); // paint active from the signal now this pane exists (a restore that named it lands here)
		this.updateQueryAlone();
		this.updateEdges();
		this.publishPanes();
		if (!minimized) requestAnimationFrame(() => revealInDocument(pane, { behavior: SCROLL_BEHAVIOR, block: "start", inline: "end" }));
		if (this.#focusOpened) {
			this.#focusOpened = false;
			void pane.updateComplete.then(() => this.focusColumn(pane));
		}
		// A maximized column is the ONLY one visible. A column opened while one is maximized ends the maximize rather
		// than arriving hidden: it was opened to be read. The strip owns this because it owns which panes exist; a pane
		// never arrives already maximized (the flag applies once the whole desired set is attached, via setMaximized).
		this.endMaximize();
	}

	/** Remove a pane by index. */
	removePane(index: number): void {
		const removed = this.panes[index];
		if (!removed) return;
		const removedKey = paneKeyOf(removed);
		// A maximized pane ends its maximize while the strip still holds it, which shows the columns the maximize hid.
		removed.setMaximized(false);
		this.savedLayout?.delete(removed); // a pane that leaves under another's maximize doesn't have a layout to restore
		removed.remove();
		const remaining = this.panes.filter((pane) => pane.activates);
		// If the removed pane held focus, move it to the nearest remaining pane that takes activation (the one now at its slot, else the last).
		if (activePane.get() === removedKey) activePane.set(remaining.length ? paneKeyOf(itemAt(remaining, Math.min(index, remaining.length - 1))) : null);
		this.ensureActive();
		this.applyActive();
		this.updateQueryAlone();
		this.updateEdges();
		this.publishPanes();
	}

	/**
	 * Mark the rightmost pane with `is-last`, so its resize handle and right border drop off, and mark the pane that
	 * grows into whatever width the others do not take.
	 *
	 * They are not always the same pane. A collapsed column is fixed at the width of its strip, so when the rightmost
	 * column is collapsed the pane before it does the growing; marking the collapsed one would leave the strip's
	 * remaining width without a pane, and showing as a gap.
	 */
	private updateEdges(): void {
		for (const pane of this.panes.filter((p) => p.docked)) {
			pane.toggleAttribute(SHU_ATTR.IS_LAST, false);
			pane.toggleAttribute(SHU_ATTR.GROWS, false);
		}
		const panes = this.columns;
		const growing = [...panes].reverse().find((p) => !p.isCollapsed);
		for (const [i, pane] of panes.entries()) {
			pane.toggleAttribute(SHU_ATTR.IS_LAST, i === panes.length - 1);
			pane.toggleAttribute(SHU_ATTR.GROWS, pane === growing);
		}
	}

	/** Activate the pane at `index` by setting the shared `activePane` signal. The signal subscriber (applyActive) paints
	 *  the DOM state; every reader (harvest, isActiveView, dimming) derives from the same signal, so they cannot disagree. */
	activatePane(index: number): void {
		const pane = this.panes[index];
		if (pane) activePane.set(paneKeyOf(pane));
	}

	/**
	 * While panes are open, one of them is the active pane. The strip owns that invariant because it owns which
	 * panes exist: a pane can be added by a restore, a reconcile, or a step, and not every path names one.
	 *
	 * Only a signal that does NOT name a pane is repaired. A signal naming a pane that is not open yet is a restore in flight:
	 * it names the pane it is about to attach, and applyActive lands it the moment it does; claiming the first pane
	 * there would steal activation from the pane being restored.
	 */
	private ensureActive(): void {
		const panes = this.panes.filter((pane) => pane.activates);
		if (panes.length === 0 || activePane.get() !== null) return;
		const takeable = panes.find((p) => !p.hasAttribute(SHU_ATTR.DATA_MINIMIZED)) ?? itemAt(panes, 0);
		activePane.set(paneKeyOf(takeable));
	}

	/** Paint the DOM active state from the `activePane` signal: exactly the pane whose key matches is active. Idempotent and
	 *  purely derived, so it is safe on every signal change and after any pane add/remove. */
	applyActive(): void {
		const key = activePane.get();
		for (const pane of this.panes) pane.setActive(paneKeyOf(pane) === key);
		if (key === null) this.removeAttribute(SHU_ATTR.ACTIVE_PANE);
		else this.setAttribute(SHU_ATTR.ACTIVE_PANE, key);
		this.updateAccordion();
	}

	/** Toggle query-alone class on the query pane for CSS-safe :only-child equivalent, among the panes laid out as columns. */
	private updateQueryAlone(): void {
		const panes = this.columns;
		const queryPane = panes.find((p) => p.getAttribute(SHU_ATTR.COLUMN_TYPE) === "query");
		if (queryPane) queryPane.classList.toggle("query-alone", panes.length === 1);
	}

	get #wraps(): boolean {
		return window.matchMedia(WRAPPED_COLUMNS_QUERY).matches;
	}

	/** Lays the columns out as the strip becomes wider or narrower, or as they wrap or stand in a row again, and shows the active one where it stands then.
	 *  C-DECISION: another change of height moves nothing, since a phone's window changes its height as a reader scrolls it. */
	#resized(): void {
		const [width, wraps] = [this.clientWidth, this.#wraps];
		if (width === this.#laidOut.width && wraps === this.#laidOut.wraps) return;
		this.#laidOut = { width, wraps };
		this.updateAccordion();
		const active = this.columns.find((pane) => paneKeyOf(pane) === activePane.get());
		if (active !== undefined) revealInDocument(active, { behavior: "auto", block: NEAREST, inline: NEAREST });
	}

	/**
	 * Keep every column open, flex-sharing the strip, collapse one only when the columns that share the remaining
	 * width would each fall below a usable minimum (i.e. the strip is too narrow). Then collapse the
	 * FEWEST leftmost columns needed so the rest clear that minimum; never the query, active, user-minimized, or
	 * user-resized panes. A purposeful minimize is the user's; the accordion only touches auto-collapse.
	 */
	updateAccordion(): void {
		if (this.isMaximized) return;
		const COLLAPSED_WIDTH = 32;
		const MIN_USABLE_WIDTH = 150; // below this a flex-shared column is too thin to read, collapse instead of showing a sliver
		const panes = this.columns;
		const stripWidth = this.clientWidth;
		// In portrait/wrap mode the flex-wrap CSS handles layout; accordion math assumes a single row.
		if (stripWidth <= 0 || panes.length <= 1 || this.#wraps) return;

		const queryPane = panes.find((p) => p.getAttribute(SHU_ATTR.COLUMN_TYPE) === "query");
		const activeIdx = panes.findIndex((p) => paneKeyOf(p) === activePane.get());

		// Start from everything-open: un-collapse every auto-collapsed pane (a user-minimized one stays minimized).
		for (const p of panes) if (!p.hasAttribute(SHU_ATTR.DATA_MINIMIZED)) p.setCollapsed(false);

		// Space the flex panes share = strip minus the slivers of minimized panes and the fixed widths of resized panes. The active
		// pane takes ACTIVE_PANE_SHARES of it, and each other flex pane one share.
		let fixed = 0;
		let flexCount = 0;
		let shares = 0;
		for (const [i, p] of panes.entries()) {
			if (p.hasAttribute(SHU_ATTR.DATA_MINIMIZED)) fixed += COLLAPSED_WIDTH;
			else if (p.fixedWidth !== undefined) fixed += p.fixedWidth;
			else {
				flexCount++;
				shares += i === activeIdx ? ACTIVE_PANE_SHARES : 1;
			}
		}

		// Collapse leftmost flex panes (never query/active/minimized/resized) only while a share of the remaining width can't clear
		// MIN_USABLE_WIDTH, and stop the moment it can, so the minimum number collapse.
		let avail = stripWidth - fixed;
		for (const [i, p] of panes.entries()) {
			if (flexCount <= 1 || avail / shares >= MIN_USABLE_WIDTH) break;
			if (p === queryPane || i === activeIdx || p.hasAttribute(SHU_ATTR.DATA_MINIMIZED) || p.fixedWidth !== undefined) continue;
			p.setCollapsed(true);
			avail -= COLLAPSED_WIDTH;
			flexCount--;
			shares--;
		}
		// Auto-collapse just changed which panes are fixed at a strip's width, so which pane grows is determined again here.
		this.updateEdges();
	}

	private get isMaximized(): boolean {
		return this.columns.some((p) => p.hasAttribute(SHU_ATTR.DATA_MAXIMIZED));
	}

	/** End any maximize, through the pane that holds it, so the strip restores the hidden panes and the page's route drops
	 *  the flag: the one path, whether the user clicked the control or opened another column. */
	private endMaximize(): void {
		this.panes.find((p) => p.hasAttribute(SHU_ATTR.DATA_MAXIMIZED))?.setMaximized(false);
	}

	private handlePaneMaximize = (e: Event): void => {
		const pane = (e as CustomEvent).target as PaneEl;
		this.applyMaximize(pane, pane.hasAttribute(SHU_ATTR.DATA_MAXIMIZED));
	};

	/** Maximize layout: every other pane is fully removed from layout (display:none), not just collapsed:
	 * the maximizing pane takes the entire strip width including the query pane area. The snapshot guard makes
	 * this idempotent: a re-application while already maximized (e.g. a pane reconcile re-affirming the
	 * flag) can never re-snapshot the hidden layout and corrupt the restore. The pane's flex is derived from
	 * its data-maximized attribute, so only display and accordion collapse need stashing. */
	applyMaximize(pane: PaneEl, maximizing: boolean): void {
		// A docked pane maximizes along its own axis, over the columns, and leaves them as they are.
		if (pane.docked) return this.publishPanes();
		if (maximizing) {
			if (this.savedLayout) return;
			this.savedLayout = new Map();
			for (const p of this.columns) this.savedLayout.set(p, { accordionCollapsed: p.accordionCollapsed, inlineDisplay: p.style.display });
			for (const p of this.columns) {
				if (p !== pane) p.style.display = HIDDEN_DISPLAY;
				else {
					p.setCollapsed(false);
					p.style.display = "";
				}
			}
			const index = this.panes.indexOf(pane);
			if (index >= 0) this.activatePane(index);
		} else {
			if (!this.savedLayout) return;
			for (const [p, s] of this.savedLayout) {
				if (!this.contains(p)) continue;
				p.style.display = s.inlineDisplay;
				p.setCollapsed(s.accordionCollapsed);
			}
			this.savedLayout = null;
			this.updateEdges();
			this.updateAccordion();
		}
		this.publishPanes();
	}

	private handlePaneExpand = (e: Event): void => {
		const pane = (e as CustomEvent).target as PaneEl;
		const index = this.panes.indexOf(pane);
		if (index >= 0) {
			pane.setMinimized(false);
			this.activatePane(index);
			this.updateAccordion();
			this.publishPanes();
			requestAnimationFrame(() => revealInDocument(pane, { behavior: SCROLL_BEHAVIOR, block: "start", inline: "center" }));
		}
	};

	private handlePaneClose = (e: Event): void => {
		// Close requests route through the pane controller (via <shu-page>), which owns the desired
		// set and the page's route. The strip never removes panes on its own, reconcile does.
		const pane = (e as CustomEvent).target as PaneEl;
		const paneId = paneKeyOf(pane);
		this.dispatchEvent(new CustomEvent(SHU_EVENT.PANE_DISMISS, { detail: { paneId }, bubbles: true, composed: true }));
	};

	private handlePaneMinimize = (e: Event): void => {
		const event = e as CustomEvent<{ minimized: boolean }>;
		const panes = this.panes;
		const index = panes.indexOf(event.target as PaneEl);
		// A minimized column can't stay active: shift to the nearest expanded column to its right, else to its left.
		if (event.detail.minimized && paneKeyOf(itemAt(panes, index)) === activePane.get()) {
			const expanded = (p: PaneEl) => p.activates && !p.hasAttribute(SHU_ATTR.DATA_MINIMIZED);
			let target = panes.findIndex((p, i) => i > index && expanded(p));
			if (target === -1) {
				for (let i = index - 1; i >= 0; i--) {
					if (expanded(itemAt(panes, i))) {
						target = i;
						break;
					}
				}
			}
			if (target !== -1) this.activatePane(target);
		}
		// A minimize always changes which pane can grow. updateAccordion determines that too, but it returns early when
		// the strip doesn't have width to share (one pane, a maximized strip, the wrapped narrow layout), so it is stated here.
		this.updateAccordion();
		this.updateEdges();
		this.publishPanes();
	};

	/** Lay the columns out again after a pane was docked or returned, which changes which panes share the strip's width. */
	layoutColumns(): void {
		this.updateQueryAlone();
		this.updateAccordion();
		this.updateEdges();
		this.publishPanes();
	}

	private handlePaneDock = (): void => this.layoutColumns();

	private handlePaneActivate = (e: Event): void => {
		const pane = (e as CustomEvent).target as PaneEl;
		const index = this.panes.indexOf(pane);
		if (index >= 0) this.activatePane(index);
	};

	/** Publish the panes this strip holds, in its order, with their labels, which the breadcrumb reads. */
	private publishPanes(): void {
		stripPanes.set(
			this.panes.map((pane) => ({
				key: paneKeyOf(pane),
				label: pane.getAttribute("label") || "",
				query: pane.getAttribute(SHU_ATTR.COLUMN_TYPE) === "query",
				docked: pane.docked,
			})),
		);
	}

	private onSlotChange = (): void => {
		this.updateQueryAlone();
		this.updateEdges();
	};

	render(): TemplateResult {
		return html`<slot @slotchange=${this.onSlotChange}></slot>`;
	}
}

defineElement(SHU_TAG.COLUMN_STRIP, ShuColumnStrip);
