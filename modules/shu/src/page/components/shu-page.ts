/**
 * <shu-page>: the page a reader opens. Once the page opens on actuality, it holds the strip of panes with the index pane
 * on the left, the page strip, and the query, and it routes what its views report: a pane opened, closed or followed, the
 * context a view states, a filter, a restored search and a move of the time cursor. Where the reader may not read, it shows
 * the page's key and how to get a delegation to it; where the page didn't open, it shows why and the build of its code.
 *
 * Light DOM: the query renders its results into the index pane from outside the pane, and the strip's panes find each
 * other through the document.
 */
import { pairingTpl } from "./pairing-link.js";
import { phraseTpl } from "./phrase.js";
import { PHRASE } from "../../domains/guide.js";
import { SHU_CONCERNS, pageConcern } from "../../domains/concern-targets.js";
import { html, nothing, type TemplateResult } from "lit";
import { DOCK_FOOTPRINT, INDEX_LABEL, INDEX_PANE_KEY, SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { ShuElement, EmptyStateSchema, applyTapTarget, findTapTarget, withinTapToolbar, type TLinkedData } from "./shu-element.js";
import { getPageTapAction, TAP_ACTION_EVENT, type TTapActionState } from "../controllers/tap-action-controller.js";
import { defineElement, loadComponent, unloadedPart } from "../controllers/element-controller.js";
import { awaitsStream, hasEventStream, streamRefusal, streamStatus, subscribeBatchedEvents } from "../controllers/event-stream-controller.js";
import { setAccessible } from "./accessible-attributes.js";
import { ARIA_PART } from "../../domains/aria.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { activePane, pageContext, stripPanes, timeCursor } from "../controllers/page-cell-controller.js";
import { paneOpsFor, type TShownLinks } from "../derivations/affordances.js";
import { BreadcrumbNavSchema } from "../domains/page-state.js";
import type { TPageOpening } from "../pipelines/open-page.js";
import { followPaneLink, openRef } from "./ref-navigation.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { FileDropController } from "../controllers/file-drop-controller.js";
import { keepFileBy } from "../controllers/file-keeping.js";
import { fileKeepingStep } from "../controllers/registry-controller.js";
import { refusalOf } from "../derivations/refusal.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { dispatchSubjectEvent } from "../controllers/subject-controller.js";
import { SCOPE, entryOf, entryOfContext } from "../domains/current-subject.js";
import { reloadFor } from "../controllers/remedy-controller.js";
import { PageContextSchema } from "../../domains/schemas.js";
import type { TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { readActualityAt } from "../client-cache/controllers/actuality-controller.js";
import { reportFailure } from "../controllers/client-log-controller.js";
import type { ShuColumnStrip } from "./shu-column-strip.js";
import type { ShuGraphQuery } from "./shu-graph-query.js";
import { appAccessLevel } from "../controllers/view-query-controller.js";
import { addressRefusal, pageOrigin, route, routeCell } from "../controllers/route-controller.js";
import { ViewQuerySchema } from "../domains/view-query.js";
import { PANE_ATTACH, dismissNewestPane, deepLinkOf, dismissPane, followShownLink, relabelPane, openStrip, requestPane, requestPaneFrom } from "../controllers/pane-controller.js";
import { PaneOpenSchema, paneIdOf, type DesiredPane } from "../derivations/pane-kinds.js";
import { holdShownLink } from "../controllers/shown-link-controller.js";
import { indexMinimizedAtOpening, indexOpensAt } from "../derivations/address.js";
import "./shu-page-key.js";
import "./shu-column-strip.js";
import { shuButtonCss } from "./styles.js";
import "./shu-column-pane.js";
import "./shu-graph-query.js";
import "./shu-index-summary.js";
import "./shu-page-strip.js";
import { loadRefusalTpl, refusalTpl } from "./load-renders.js";
import { SCOPE_NOTICE, scopeNoticeTpl } from "./shu-scope-notice.js";
import { AccessHorizonController } from "../controllers/access-horizon-controller.js";
import { followWindowEnd } from "../controllers/page-window-controller.js";
import { instantSaid } from "../controllers/clock-controller.js";
import "./shu-live-region.js";

/** The page's layout. The page is as tall as the window, a refusal of the whole page takes the height it needs, and the app container the rest, so the page
 *  doesn't scroll a refusal out of the window. The app container is the containing block for a docked pane, which overlays the columns above the page
 *  strip and doesn't take layout space. PaneDock sets the strip's footprint to the docked pane's closed height, so the columns
 *  end above the pane; it is 0 where a pane isn't docked. */
const LAYOUT_STYLE = `${SHU_TAG.PAGE} { display: flex; flex-direction: column; height: 100vh; height: 100dvh; }
.app-container { display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden; position: relative; }
.app-container > shu-column-strip { flex: 1; min-height: 0; margin-bottom: var(${DOCK_FOOTPRINT}, 0px); }
.keyed-page { padding: var(--shu-space-5); max-width: var(--shu-reading-w); }
shu-page[data-drop] .app-container { outline: var(--shu-border-w) dashed var(--shu-accent); outline-offset: calc(-1 * var(--shu-border-w)); }
${shuButtonCss(".keyed-page button")}`;

/** The id of the page's layout stylesheet in the document. */
const LAYOUT_STYLE_ID = "shu-page-layout";

/** The label of the actions bar's pane, which the page always holds, docked along the bottom unless the address places it. */
const ACTIONS_LABEL = "Actions";

/** The page target of a remedy control, which the keyed page offers as the refusals do. */
const REFUSAL_REMEDY = pageConcern("refusal-remedy");

/** What a drop on the page does. */
export const DROP_ON_PAGE = "keep and open them";
/** What the page states of the file `name` above why actuality refused to keep it. */
export const fileNotKeptSaid = (name: string): string => `${name} wasn't kept.`;

/** The refusal of a page mounted before its start states how it opened. */
export const OPENING_UNSET_REFUSAL = "<shu-page> was mounted before its opening property was set. The page's start code sets how the page opened first.";

export class ShuPage extends ShuElement<typeof EmptyStateSchema> {
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static domainSelector = SHU_TAG.PAGE;

	/** How the page opened, which the page's start sets before it mounts the page. */
	opening: TPageOpening | undefined = undefined;

	constructor() {
		super(EmptyStateSchema);
	}

	/** Each file of the last drop that actuality refused to keep, with its refusal. */
	#notKept: { name: string; refusal: TPageRefusal }[] = [];

	/** Files dropped on the page are kept, and the record of each opens. */
	protected readonly fileDrop = new FileDropController(this, {
		accepts: () => this.opening?.status === "opened" && fileKeepingStep() !== undefined,
		take: (files) => this.#keepDropped(files),
		target: DROP_ON_PAGE,
	});

	async #keepDropped(files: readonly File[]): Promise<void> {
		const keep = fileKeepingStep();
		if (keep === undefined) throw new Error("a drop was taken while the page holds no step that keeps a file");
		this.#notKept = [];
		this.requestUpdate();
		let opened = 0;
		for (const file of files) {
			try {
				const target = await keepFileBy(keep.method, file);
				openRef(this, { kind: REF_DENOTES.individual, target }, opened++ > 0);
			} catch (err) {
				this.#notKept = [...this.#notKept, { name: file.name, refusal: refusalOf(err) }];
				this.requestUpdate();
			}
		}
	}

	/** From when the instance holds the accesses of its records, where the page's window of accesses begins before it. */
	readonly #horizon = new AccessHorizonController(this);

	#horizonTpl(): TemplateResult | typeof nothing {
		const horizon = this.#horizon.page;
		if (horizon === undefined || horizon === null) return loadRefusalTpl(this.#horizon);
		const { since } = horizon;
		const held = since === undefined ? "hasn't recorded an access" : `holds accesses since ${instantSaid(since)}`;
		return scopeNoticeTpl(SCOPE_NOTICE.horizon, html`This instance ${held}, so the page's window leaves out the records accessed earlier.`);
	}

	createRenderRoot(): HTMLElement {
		return this;
	}

	#opening(): TPageOpening {
		if (this.opening === undefined) throw new Error(OPENING_UNSET_REFUSAL);
		return this.opening;
	}

	/** Returns the page's strip of panes. Throws before the page renders it. */
	#strip(): ShuColumnStrip {
		const strip = this.querySelector<ShuColumnStrip>(SHU_TAG.COLUMN_STRIP);
		if (strip === null) throw new Error("<shu-page> hasn't rendered its strip of panes yet, so the strip can't be used");
		return strip;
	}
	#indexPane = () => this.#strip().panes.find((pane) => pane.dataset.columnKey === INDEX_PANE_KEY) ?? null;
	#query = (): ShuGraphQuery | null => this.querySelector<ShuGraphQuery>(SHU_TAG.GRAPH_QUERY);
	/** Returns the view a pane shows: the query for the index pane, into which it renders its results, and the first child of
	 *  each other pane. */
	#viewOf = (pane: Element | undefined | null): Element | null => (pane && pane === this.#indexPane() ? this.#query() : (pane?.firstElementChild ?? null));
	/** The pane `id` names: its column key, or for the page's index pane, its column type. */
	#paneElement = (id: string | null) => this.#strip().panes.find((p) => (p.dataset.columnKey ?? p.getAttribute(SHU_ATTR.COLUMN_TYPE)) === id);
	/** Returns the strip's element for the active pane. */
	#activePaneElement = (): HTMLElement | undefined => this.#paneElement(activePane.get());

	// X-DECISION: the events the page follows are the steps of other callers: a feature's line, another reader's call, a call of a model's turn. The address
	// one returns opens a view the page doesn't show, as a step that shows a view always has. A view the page shows is where its reader has it, so the
	// control that keeps the view with its reader's active record decides: the page follows the address at once where the view states that control on or
	// holds none, and leaves the view where it states it off. The call that returned the address offers it as a link in both cases. A reader's own call is
	// followed where its response returns (`dispatchAffordanceFromResponse`), as a press is.
	/** Holds the address each step of another caller returned for a view, for the call that returned it to offer, and follows the latest at once as a press on a link
	 *  does, beside the panes the page shows, unless the page shows the view and the view states that it doesn't follow. */
	#takeShownLink({ href, offered }: TShownLinks): void {
		for (const link of offered) holdShownLink(link.path, link.href);
		const link = deepLinkOf(href);
		const shown = link === null ? undefined : this.#paneElement(paneIdOf(link.pane))?.querySelector(`[${SHU_ATTR.FOLLOWS}]`);
		if (shown?.getAttribute(SHU_ATTR.FOLLOWS) !== String(false)) followShownLink(this, href);
	}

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
		this.watchSignal(addressRefusal());
		this.autoTeardown(followWindowEnd());
		void this.#horizon.run();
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
			if (main === null) throw new Error("<shu-page> isn't inside the page's main area, which it marks busy while the event stream connects");
			this.watchSignal(streamRefusal());
			this.watchSignal(streamStatus().state, (status) => setAccessible(main, { [ARIA_PART.busy]: String(awaitsStream(status)) }));
		}
		this.watchSignal(getPageTapAction().state, ({ primed }: TTapActionState) => {
			if (primed !== null) return this.setAttribute(SHU_ATTR.TAP_ACTION, primed);
			this.#clearActiveTapElement();
			this.removeAttribute(SHU_ATTR.TAP_ACTION);
		});
		// The pointer or the keyboard focus highlights the target the primed action would take. A press takes what is under the pointer, so the
		// highlight follows the browser's enter events too, which name an element that the layout moved there.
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
			requestPaneFrom(e, parsed.data.pane, parsed.data.addToSelection, parsed.data.route);
		}) as EventListener);
		// A completed step's products with view markers open a pane each, the latest operation per pane in a batch. A step that returns a view's address
		// opens the view by that link (`#takeShownLink`).
		this.autoTeardown(
			subscribeBatchedEvents({
				onBatch: (events) => {
					for (const op of paneOpsFor(events).values()) {
						if (!("href" in op)) requestPane({ paneType: "component", ...op });
						else this.#takeShownLink(op);
					}
				},
				// A view a step showed while the stream was down is one its reader didn't watch, so its pane doesn't open late.
				onReconnect: () => undefined,
			}),
		);
		// A view's context becomes the page's context, and a context from the active pane activates its subject.
		this.autoListen(this, SHU_EVENT.CONTEXT_CHANGE, ((e: CustomEvent) => {
			const context = PageContextSchema.parse(e.detail);
			pageContext.set(context);
			const activeView = this.#viewOf(this.#activePaneElement());
			if (activeView !== null && e.target === activeView) dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: entryOfContext(context) });
		}) as EventListener);
		// The time cursor holds the moment of each read of actuality. A window holds a few thousand records, so the page reads
		// actuality around each moment the cursor names.
		this.autoTeardown(
			timeCursor.subscribe(
				(at) => void readActualityAt(at).catch((err: unknown) => reportFailure(SHU_TAG.PAGE, "actuality could not be read at the time the cursor is set to", err)),
			),
		);
		this.autoListen(this, SHU_EVENT.SEARCH_RESTORE, ((e: CustomEvent) => {
			const query = this.#query();
			if (!query) throw new Error("the page has no <shu-graph-query>, so the search can't be restored");
			query.restoreSearch(ViewQuerySchema.parse(e.detail.query));
		}) as EventListener);
		// A breadcrumb activates the pane at its index, and index 0 also deselects the query's rows.
		this.autoListen(this, "breadcrumb-nav", ((e: CustomEvent) => {
			const { index } = BreadcrumbNavSchema.parse(e.detail);
			if (index === 0) this.#query()?.deselectAll();
			const paneId = this.#strip().panes[index]?.dataset.columnKey;
			if (paneId) activePane.set(paneId);
		}) as EventListener);
		// The active pane's subject is the page scope's.
		this.autoTeardown(activePane.subscribe(() => this.#raiseActivePaneSubject("activate")));
		this.autoTeardown(stripPanes.subscribe(() => this.#raiseActivePaneSubject("update")));
		void this.updateComplete.then(() => this.#openPanes(opening.shown));
	}

	/** Opens the panes the route states, beside the index pane the page renders, and opens the index pane as the route comes to list other records. */
	#openPanes(shown: string[]): void {
		const actions: DesiredPane = { paneType: "component", tag: SHU_TAG.ACTIONS_BAR, label: ACTIONS_LABEL, docked: true };
		openStrip(this.#strip(), { load: (tag) => loadComponent(tag), attach: PANE_ATTACH }, [actions]);
		// The index pane minimizes to its spine to give actuality's views room, and opens for an address that names a type or a search.
		// A press opens or minimizes it again.
		// X-DECISION: an address that names a type or a search opens the index, whose minimized state an earlier page kept, since the
		// pane persists it and that address names the list the index shows.
		const { label, q } = route();
		const minimized = indexMinimizedAtOpening({ shown: shown.length, indexActive: activePane.get() === INDEX_PANE_KEY, label, q });
		if (minimized !== undefined) this.#minimizeIndex(minimized);
		this.autoTeardown(
			routeCell().subscribe((next, before) => {
				if (indexOpensAt(next, before)) this.#minimizeIndex(false);
			}),
		);
	}

	#minimizeIndex(minimized: boolean): void {
		const index = this.#indexPane();
		if (!index) throw new Error("the page has no index pane, which it always holds, so the pane can't be minimized or opened");
		index.setMinimized(minimized);
	}

	render(): TemplateResult {
		const unloaded = unloadedPart().get();
		const refusal = unloaded === undefined ? nothing : refusalTpl(unloaded, { target: SHU_CONCERNS["part-unloaded"] });
		const addressed = addressRefusal().get();
		const address = addressed === null ? nothing : refusalTpl(addressed, { target: SHU_CONCERNS["address-refused"] });
		const refused = hasEventStream() ? streamRefusal().get() : null;
		const stream = refused === null ? nothing : refusalTpl(refused, { target: SHU_CONCERNS["stream-refused"] });
		const notKept = this.#notKept.map(({ name, refusal }) => html`<div>${fileNotKeptSaid(name)} ${refusalTpl(refusal)}</div>`);
		return html`<shu-live-region politeness="polite"></shu-live-region><shu-live-region politeness="assertive"></shu-live-region>${refusal}${address}${stream}${this.#horizonTpl()}${notKept}${this.#content()}`;
	}

	/** What the page shows: the key to give where the reader may not read, why the page didn't start, or the page's columns. */
	#content(): TemplateResult {
		const opening = this.#opening();
		if (opening.status === "keyed")
			return html`<div class="keyed-page" data-concern=${SHU_CONCERNS["page-started"]}>
				<h1>${phraseTpl("visitor")}</h1>
				<p>${PHRASE.visitor.means} Here, that is nothing. There are two ways to get access:</p>
				${pairingTpl(" with your passkey, if it has access here.")}
				<p>${phraseTpl("askForAccess")}: ${PHRASE.askForAccess.means}</p>
				<shu-page-key controller=${opening.controller}></shu-page-key>
				<p>The key is for this browser at ${pageOrigin()}. Another browser or another address of this instance has a different one.</p>
				<button type="button" data-concern=${REFUSAL_REMEDY.concern} @click=${() => reloadFor("client")}>Reload the page</button>
			</div>`;
		if (opening.status === "failed")
			return html`<div>
				${refusalTpl(opening.refusal)}
				<div data-concern=${SHU_CONCERNS["page-build"]}>${opening.build}</div>
			</div>`;
		return html`<div class="app-container" data-concern=${SHU_CONCERNS["page-started"]}>
				<shu-column-strip>
					<shu-column-pane label=${INDEX_LABEL} column-type="query" closable="false" active data-column-key=${INDEX_PANE_KEY}>
						<shu-graph-query></shu-graph-query>
						<shu-index-summary slot="spine"></shu-index-summary>
					</shu-column-pane>
				</shu-column-strip>
				<shu-page-strip></shu-page-strip>
			</div>`;
	}
}

defineElement(SHU_TAG.PAGE, ShuPage);
