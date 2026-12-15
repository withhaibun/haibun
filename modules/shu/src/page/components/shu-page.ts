/**
 * <shu-page>: the page a reader opens. Once the page opens on actuality, it holds the strip of panes with the index pane
 * on the left, the page strip, and the query, and it routes what its views report: a pane opened, closed or followed, the
 * context a view states, a filter, a restored search and a move of the time cursor. Where the reader may not read, it shows
 * the page's key and how to get a delegation to it; where the page didn't open, it shows why and the build of its code.
 *
 * Light DOM: the query renders its results into the index pane from outside the pane, and the strip's panes find each
 * other through the document.
 */
import { deploymentPairingPage } from "../controllers/hydration-controller.js";
import { SHU_CONCERNS, pageConcern } from "../../domains/concern-targets.js";
import { hasCatalog, landingType } from "../controllers/catalog-controller.js";
import { html, nothing, type TemplateResult } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { DOCK_FOOTPRINT, INDEX_PANE_KEY, SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { ShuElement, EmptyStateSchema, applyTapTarget, findTapTarget, withinTapToolbar, type TLinkedData } from "./shu-element.js";
import { getPageTapAction, TAP_ACTION_EVENT, type TTapActionState } from "../controllers/tap-action-controller.js";
import { defineElement, loadComponent, unloadedPart } from "../controllers/element-controller.js";
import { awaitsStream, hasEventStream, streamRefusal, streamStatus, subscribeBatchedEvents } from "../controllers/event-stream-controller.js";
import { setAccessible } from "./accessible-attributes.js";
import { ARIA_PART } from "../../domains/aria.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { activePane, pageContext, stripPanes, timeCursor } from "../controllers/page-cell-controller.js";
import { paneOpsFor } from "../derivations/affordances.js";
import { BreadcrumbNavSchema, FilterChangeSchema } from "../domains/page-state.js";
import type { TPageOpening } from "../pipelines/open-page.js";
import { followPaneLink, linkTpl } from "./ref-navigation.js";
import { dispatchSubjectEvent } from "../controllers/subject-controller.js";
import { SCOPE, entryOf, entryOfContext } from "../domains/current-subject.js";
import { reloadFor } from "../controllers/remedy-controller.js";
import { PageContextSchema } from "../../domains/schemas.js";
import type { TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { setActiveViewId } from "../graph/controllers/graph-data-controller.js";
import { readActualityAt } from "../client-cache/controllers/actuality-controller.js";
import { reportFailure } from "../controllers/client-log-controller.js";
import type { ShuColumnStrip } from "./shu-column-strip.js";
import type { ShuGraphQuery } from "./shu-graph-query.js";
import { appAccessLevel, viewQuery } from "../controllers/view-query-controller.js";
import { ViewQuerySchema } from "../domains/view-query.js";
import { PANE_ATTACH, activatePane, dismissNewestPane, dismissPane, relabelPane, openStrip, requestPane, requestPaneFrom, restorePanes } from "../controllers/pane-controller.js";
import { PaneOpenSchema } from "../derivations/pane-kinds.js";
import { indexMinimizedAtOpening } from "../derivations/address.js";
import "./shu-page-key.js";
import "./shu-column-strip.js";
import { shuButtonCss } from "./styles.js";
import "./shu-column-pane.js";
import "./shu-graph-query.js";
import "./shu-index-summary.js";
import "./shu-page-strip.js";
import "./shu-refusal.js";
import "./shu-live-region.js";

/** The page's layout. The app container is the containing block for a docked pane, which overlays the columns above the page
 *  strip and doesn't take layout space. PaneDock sets the strip's footprint to the docked pane's closed height, so the columns
 *  end above the pane; it is 0 where a pane isn't docked. */
const LAYOUT_STYLE = `.app-container { display: flex; flex-direction: column; height: 100vh; height: 100dvh; overflow: hidden; position: relative; }
.app-container > shu-column-strip { flex: 1; min-height: 0; margin-bottom: var(${DOCK_FOOTPRINT}, 0px); }
.keyed-page { padding: var(--shu-space-5); max-width: var(--shu-reading-w); }
${shuButtonCss(".keyed-page button")}`;

/** The id of the page's layout stylesheet in the document. */
const LAYOUT_STYLE_ID = "shu-page-layout";

/** The label of the actions bar's pane, which the page always holds, docked along the bottom unless the address places it. */
const ACTIONS_LABEL = "Actions";

/** The page target of a remedy control, which the keyed page offers as the refusals do. */
const REFUSAL_REMEDY = pageConcern("refusal-remedy");

export class ShuPage extends ShuElement<typeof EmptyStateSchema> {
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static schema = EmptyStateSchema;
	static domainSelector = SHU_TAG.PAGE;

	/** How the page opened, which the page's start sets before it mounts the page. */
	opening: TPageOpening | undefined = undefined;
	/** The path the site serves its routes under. */
	apiBase: string | undefined = undefined;

	constructor() {
		super(EmptyStateSchema);
	}

	createRenderRoot(): HTMLElement {
		return this;
	}

	#opening(): TPageOpening {
		if (this.opening === undefined) throw new Error("<shu-page> is mounted after the page's start sets how the page opened");
		return this.opening;
	}

	#apiBase(): string {
		if (this.apiBase === undefined) throw new Error("<shu-page> is mounted after the page's start sets the path the site serves its routes under");
		return this.apiBase;
	}

	/** Returns the page's strip of panes. Throws before the page renders it. */
	#strip(): ShuColumnStrip {
		const strip = this.querySelector<ShuColumnStrip>(SHU_TAG.COLUMN_STRIP);
		if (strip === null) throw new Error("<shu-page> reads its strip of panes after it renders it");
		return strip;
	}
	#indexPane = () => this.#strip().panes.find((pane) => pane.dataset.columnKey === INDEX_PANE_KEY) ?? null;
	#query = (): ShuGraphQuery | null => this.querySelector<ShuGraphQuery>(SHU_TAG.GRAPH_QUERY);
	/** Returns the view a pane shows: the query for the index pane, into which it renders its results, and the first child of
	 *  each other pane. */
	#viewOf = (pane: Element | undefined | null): Element | null => (pane && pane === this.#indexPane() ? this.#query() : (pane?.firstElementChild ?? null));
	/** Returns the pane that shows a view: the index pane for the query, and the enclosing column pane for each other view. */
	#paneOf = (view: Element | null): Element | null => (view && view === this.#query() ? this.#indexPane() : (view?.closest?.(SHU_TAG.COLUMN_PANE) ?? null));
	/** Returns the strip's element for the active pane. */
	/** The pane `id` names: its column key, or for the page's index pane, its column type. */
	#paneElement = (id: string | null) => this.#strip().panes.find((p) => (p.dataset.columnKey ?? p.getAttribute(SHU_ATTR.COLUMN_TYPE)) === id);
	#activePaneElement = (): HTMLElement | undefined => this.#paneElement(activePane.get());

	#activeTapElement: HTMLElement | null = null;

	#clearActiveTapElement(): void {
		if (this.#activeTapElement) {
			this.#activeTapElement.removeAttribute(SHU_ATTR.TAP_ACTIVE);
			this.#activeTapElement = null;
		}
	}

	#setActiveTapElement(el: HTMLElement | null): void {
		if (this.#activeTapElement === el) return;
		this.#clearActiveTapElement();
		if (el) {
			el.setAttribute(SHU_ATTR.TAP_ACTIVE, "");
			this.#activeTapElement = el;
		}
	}

	/** Dispatches the page scope's entry from the active pane. A move to a pane that shows a subject activates the subject, and
	 *  a change of columns updates the entry to the active pane's subject. A pane that doesn't show a subject doesn't activate
	 *  one, so a move to a log beside a conversation keeps the active record. */
	#raiseActivePaneSubject(type: "activate" | "update"): void {
		const subjectOf = (pane: Element | null | undefined): TContextPattern[] | null =>
			(this.#viewOf(pane) as { paneSubject?(): TContextPattern[] | null } | null)?.paneSubject?.() ?? null;
		const patterns = subjectOf(this.#activePaneElement());
		if (patterns === null) {
			// A change of columns to a pane that doesn't show a subject empties the page scope's entry only when every other
			// open pane lacks one: the record pane closing ends its entry, and the actions bar collapsing to its strip
			// leaves the entry of the pane that stands beside it.
			if (type === "update" && !this.#strip().panes.some((pane) => subjectOf(pane) !== null))
				dispatchSubjectEvent({ type, scope: SCOPE.page, entry: entryOf([], appAccessLevel()) });
			return;
		}
		dispatchSubjectEvent({ type, scope: SCOPE.page, entry: entryOf(patterns, appAccessLevel()) });
	}

	protected override onConnected(): void {
		this.autoTeardown(unloadedPart().subscribe(() => this.requestUpdate()));
		// The layout styles the document's elements, as the page renders into light DOM, so it is a stylesheet of the document.
		if (document.getElementById(LAYOUT_STYLE_ID) === null) {
			const style = document.createElement("style");
			style.id = LAYOUT_STYLE_ID;
			style.textContent = LAYOUT_STYLE;
			document.head.appendChild(style);
		}
		const opening = this.#opening();
		if (opening.status !== "opened") return;
		// The page's main area is busy until actuality's events reach the page, so what a step shows once the page opens reaches it, or
		// until the page states the site's refusal of its stream.
		if (hasEventStream()) {
			const main = this.closest(concernSelector({ concern: SHU_CONCERNS.main }));
			if (main === null) throw new Error("<shu-page> follows actuality inside the page's main area");
			this.watchSignal(streamRefusal());
			this.watchSignal(streamStatus().state, (status) => setAccessible(main, { [ARIA_PART.busy]: String(awaitsStream(status)) }));
		}
		this.watchSignal(getPageTapAction().state, ({ primed }: TTapActionState) => {
			if (primed !== null) return this.setAttribute(SHU_ATTR.TAP_ACTION, primed);
			this.#clearActiveTapElement();
			this.removeAttribute(SHU_ATTR.TAP_ACTION);
		});
		// The pointer or the keyboard focus highlights the target the primed action would take.
		const onPointer = (e: Event): void => {
			const { primed } = getPageTapAction().state.get();
			if (primed !== null) this.#setActiveTapElement(findTapTarget(e.composedPath(), primed));
		};
		for (const type of ["pointermove", "pointerover", "focusin"]) this.autoListen(window, type, onPointer, { capture: true, passive: true });
		this.autoListen(
			window,
			"click",
			(e: Event) => {
				const { primed } = getPageTapAction().state.get();
				const path = e.composedPath();
				if (primed === null || withinTapToolbar(path)) return;
				e.preventDefault();
				e.stopImmediatePropagation();
				const target = findTapTarget(path, primed);
				this.#clearActiveTapElement();
				getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.APPLY, shiftKey: e instanceof MouseEvent && e.shiftKey });
				if (target) applyTapTarget(path, target, primed);
			},
			{ capture: true },
		);
		const releaseShift = (): void => {
			getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.RELEASE_SHIFT });
		};
		this.autoListen(window, "keydown", ((e: KeyboardEvent) => {
			if (e.key === "Escape" && getPageTapAction().state.get().primed !== null) {
				this.#clearActiveTapElement();
				getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.CLEAR });
			}
		}) as EventListener);
		this.autoListen(window, "keyup", ((e: KeyboardEvent) => {
			if (e.key === "Shift") releaseShift();
		}) as EventListener);
		this.autoListen(window, "blur", releaseShift);
		// Each listener ends with the page: a pane opened, closed or followed, a context a view states, a filter, a restored
		// search, a move of the time cursor and of the active pane.
		this.autoListen(this, SHU_EVENT.PANE_DISMISS, ((e: CustomEvent) => {
			const paneId = e.detail?.paneId;
			if (typeof paneId === "string" && paneId !== INDEX_PANE_KEY) dismissPane(paneId);
		}) as EventListener);
		// Escape in the strip closes the newest column, and the column it was opened from takes the focus.
		this.autoListen(this, SHU_EVENT.PANE_DISMISS_NEWEST, () => {
			const opener = this.#paneElement(dismissNewestPane() ?? null);
			if (opener !== undefined) this.#strip().focusColumn(opener);
		});
		// A view titles the pane it is in by what it read.
		this.autoListen(this, SHU_EVENT.PANE_RELABEL, ((e: CustomEvent<{ label: string }>) => relabelPane(e, e.detail.label)) as EventListener);
		// A click on a pane link opens the linked pane beside the pane that holds it, in the capture phase, before a view under
		// the link receives the click.
		this.autoListen(this, "click", followPaneLink as EventListener, { capture: true });
		// A view in another bundle opens a pane through this event, since that bundle's panes aren't the page's.
		this.autoListen(this, SHU_EVENT.PANE_OPEN, ((e: CustomEvent) => {
			const parsed = PaneOpenSchema.safeParse(e.detail);
			if (!parsed.success) throw new Error(`[shu] ${SHU_EVENT.PANE_OPEN}: invalid pane request: ${parsed.error.message}`);
			requestPaneFrom(e, parsed.data.pane, parsed.data.addToSelection);
		}) as EventListener);
		// A completed step's products with view markers open a pane each, the latest operation per pane in a batch.
		this.autoTeardown(
			subscribeBatchedEvents({
				onBatch: (events) => {
					for (const op of paneOpsFor(events).values()) requestPane({ paneType: "component", tag: op.tag, label: op.label, data: op.data });
				},
			}),
		);
		// A view's context becomes the page's context, and a context from the active pane activates its subject.
		this.autoListen(this, SHU_EVENT.CONTEXT_CHANGE, ((e: CustomEvent) => {
			const context = PageContextSchema.parse(e.detail);
			pageContext.set(context);
			const statedBy = this.#paneOf(e.target as Element | null);
			if (statedBy && statedBy === this.#activePaneElement()) dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: entryOfContext(context) });
		}) as EventListener);
		// The shown results are older than what actuality holds: the result total pulses with a sync glyph until a read again.
		this.autoListen(this, SHU_EVENT.SYNC_AVAILABLE, () => this.querySelector(".result-total")?.classList.add("has-sync"));
		this.autoListen(this, "sync-request", () => {
			const query = this.#query();
			if (query) {
				void query.loadMetadata?.();
				void query.executeQuery?.();
			}
			this.querySelector(".result-total")?.classList.remove("has-sync");
		});
		// The time cursor holds the moment of each read of actuality. A window holds a few thousand records, so the page reads
		// actuality around each moment the cursor names.
		this.autoTeardown(
			timeCursor.subscribe(
				(at) => void readActualityAt(at).catch((err: unknown) => reportFailure(SHU_TAG.PAGE, "actuality could not be read at the moment the cursor names", err)),
			),
		);
		this.autoListen(this, SHU_EVENT.FILTER_CHANGE, ((e: CustomEvent) => {
			const { asked, ...filters } = FilterChangeSchema.parse(e.detail);
			this.#query()?.setFilters?.(filters);
			// A search the reader asked for restores the index pane from its spine; the bar's restore of its own search at load
			// leaves the pane as it is.
			if (asked) this.#indexPane()?.setMinimized(false);
		}) as EventListener);
		this.autoListen(this, SHU_EVENT.SEARCH_RESTORE, ((e: CustomEvent) => {
			const query = this.#query();
			if (!query) throw new Error("search-restore: the page doesn't hold a shu-graph-query, so the search isn't restored");
			query.restoreSearch(ViewQuerySchema.parse(e.detail.query));
		}) as EventListener);
		// A breadcrumb activates the pane at its index, and index 0 also deselects the query's rows.
		this.autoListen(this, "breadcrumb-nav", ((e: CustomEvent) => {
			const { index } = BreadcrumbNavSchema.parse(e.detail);
			if (index === 0) this.#query()?.deselectAll?.();
			const paneId = this.#strip().panes[index]?.dataset.columnKey;
			if (paneId) activatePane(paneId);
		}) as EventListener);
		// The active pane's column type is the snapshot store's active view, and its subject is the page scope's.
		this.autoTeardown(
			activePane.subscribe(() => {
				const { panes } = this.#strip();
				const index = panes.findIndex((p) => (p.dataset.columnKey ?? p.getAttribute(SHU_ATTR.COLUMN_TYPE)) === activePane.get());
				setActiveViewId(index >= 0 ? (panes[index]?.getAttribute(SHU_ATTR.COLUMN_TYPE) ?? null) : null);
				this.#raiseActivePaneSubject("activate");
			}),
		);
		this.autoTeardown(stripPanes.subscribe(() => this.#raiseActivePaneSubject("update")));
		void this.updateComplete.then(() => this.#openPanes(opening.shown));
	}

	/** Opens the panes the address names, beside the index pane the page renders. */
	#openPanes(shown: string[]): void {
		const strip = this.#strip();
		strip.activatePane(0);
		const apiBase = this.#apiBase();
		openStrip(strip, { load: (tag) => loadComponent(tag), attach: PANE_ATTACH }, [
			{ pane: { paneType: "component", tag: SHU_TAG.ACTIONS_BAR, label: ACTIONS_LABEL, docked: true }, attributes: { "api-base": apiBase } },
		]);
		// The page renders the index pane, so the pane machine doesn't create it or set it active. A hash that names panes replaces
		// the active pane; one that doesn't leaves the index pane active.
		if (activePane.get() === null) activePane.set(INDEX_PANE_KEY);
		restorePanes();
		// The index pane minimizes to its spine to give actuality's views room, and opens for an address that names a type or a search.
		// A press opens or minimizes it again.
		// X-DECISION: an address that names a type or a search opens the index, whose minimized state an earlier page kept, since the
		// pane persists it and that address names the list the index shows.
		const { label, q } = viewQuery.current;
		const minimized = indexMinimizedAtOpening({ shown: shown.length, indexActive: activePane.get() === INDEX_PANE_KEY, label, q });
		if (minimized !== undefined) {
			const index = this.#indexPane();
			if (!index) throw new Error("the page opened without an index pane");
			index.setMinimized(minimized);
		}
	}

	render(): TemplateResult {
		const unloaded = unloadedPart().get();
		const refusal = unloaded === undefined ? nothing : html`<shu-refusal data-concern=${SHU_CONCERNS["part-unloaded"]} .refusal=${unloaded}></shu-refusal>`;
		const streamRefused = hasEventStream() ? streamRefusal().get() : null;
		const stream =
			streamRefused === null
				? nothing
				: html`<shu-refusal data-concern=${SHU_CONCERNS["stream-refused"]} .refusal=${{ error: streamRefused, remedy: { do: "reload", what: "client" } }}></shu-refusal>`;
		return html`<shu-live-region politeness="polite"></shu-live-region><shu-live-region politeness="assertive"></shu-live-region>${refusal}${stream}${this.#content()}`;
	}

	/** The link to the page this site serves that pairs the page's key, where the deployment names one. */
	#pairing(): TemplateResult | typeof nothing {
		const page = deploymentPairingPage();
		return page === undefined ? nothing : html`<p>${linkTpl(page, "Pair this browser", { concern: pageConcern("pairing-page"), linkClass: "" })}, such as with a passkey.</p>`;
	}

	/** What the page shows: the key to give where the reader may not read, why the page didn't start, or the page's columns. */
	#content(): TemplateResult {
		const opening = this.#opening();
		if (opening.status === "keyed")
			return html`<div class="keyed-page">
				<p>This page doesn't have access. Give the key below to the person who controls this instance. They delegate to the key, for example by naming it in the
				instance's configuration.</p>
				${this.#pairing()}
				<shu-page-key controller=${opening.controller}></shu-page-key>
				<p>This browser keeps the key for ${location.origin}.</p>
				<button type="button" data-concern=${REFUSAL_REMEDY.concern} @click=${() => reloadFor("client")}>Reload the page</button>
			</div>`;
		if (opening.status === "failed")
			return html`<div>
				<shu-refusal .refusal=${{ error: `This page didn't start. ${opening.reason}`, remedy: { do: "reload", what: "client" } }}></shu-refusal>
				<div data-concern=${SHU_CONCERNS["page-build"]}>${opening.build}</div>
			</div>`;
		const apiBase = this.#apiBase();
		return html`<div class="app-container">
				<shu-column-strip>
					<shu-column-pane label="" column-type="query" closable="false" active data-column-key=${INDEX_PANE_KEY}>
						<shu-graph-query api-base=${apiBase} label=${ifDefined(hasCatalog() ? landingType() : undefined)} sort-order="desc"></shu-graph-query>
						<shu-index-summary slot="spine"></shu-index-summary>
					</shu-column-pane>
				</shu-column-strip>
				<shu-page-strip api-base=${apiBase}></shu-page-strip>
			</div>`;
	}
}

defineElement(SHU_TAG.PAGE, ShuPage);
