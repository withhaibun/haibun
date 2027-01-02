/**
 * The corner controls on the page strip and the one popover they open: the settings, the level records are selected at with the
 * authority a reader holds, the time offset with the page's window of time and actuality's playback, and the full text of the page's status. One corner
 * is open at a time. The popover floats in the top layer above the strip, so it doesn't cover a docked pane's input line.
 */
import { ObserverController } from "../controllers/observer-controller.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { pageConcern, SHU_CONCERNS, SHU_TARGETS, type TShuConcern } from "../../domains/concern-targets.js";
import { ARIA_PARTS } from "../../domains/aria.js";
import { controlState, roleOf, labelledAs } from "./accessible-attributes.js";
import { html, nothing, type ReactiveController, type TemplateResult } from "lit";
import { customElementsHtml, safeHTML } from "../derivations/safe-html.js";
import { appAccessLevel } from "../controllers/view-query-controller.js";
import { pageWindowSaid } from "../controllers/page-window-controller.js";
import { heldWithOpen, HoldingsController } from "../controllers/holdings-controller.js";
import { identityNow } from "../controllers/authority-controller.js";
import { spanOf, spanSaid } from "../derivations/time-format.js";
import { accessLabel, accessSaid, type THoldingCounts } from "../derivations/holding-said.js";
import { pointedAt } from "./pointed.js";
import { CANCEL_LABEL, PAGE_SETTINGS_TITLE, PERMISSIONS_SLOT, SHU_TAG, SHU_VIEW_TITLE } from "../../domains/elements.js";
import { actualitySpan } from "../client-cache/controllers/actuality-controller.js";
import { catalog, followCatalog, hasCatalog } from "../controllers/catalog-controller.js";
import { HOLDINGS_READ } from "./shu-permissions.js";
import type { TControllerHost } from "./controller-host.js";
import { awaitingOf, type TAwaiting } from "../derivations/target-counts.js";
import { TargetCountsController } from "../controllers/target-counts-controller.js";
import { LEVEL_ALONE } from "../controllers/selection-controller.js";
import { requestPane, showsPane } from "../controllers/pane-controller.js";
import { SHU_EVENT, SHU_TAP_ACTIONS, type TTapAction } from "../../domains/elements.js";
import { getPageTapAction, TAP_ACTION_EVENT, TAP_ACTION_RUNS, type TCopyResult } from "../controllers/tap-action-controller.js";
import { columnActionsPane, pageDrawer } from "../controllers/page-cell-controller.js";
import { PAGE_DRAWER as CORNER, type TPageDrawer } from "../domains/settings.js";
import { applyTapTarget, findTapTarget, ShuElement, type TColumnAction } from "./shu-element.js";
import { STEP_ASKS } from "@haibun/core/lib/domains/hypermedia.js";
import { settingsAreaTpl } from "./settings-area.js";
import { iconToggle } from "./styles.js";
import { PHRASE } from "../../domains/guide.js";
import { stepControl } from "./step-control.js";
import type { TViewDrawerUpdate } from "../controllers/view-drawer-controller.js";
import type { ShuColumnPane } from "./shu-column-pane.js";
import "./shu-theme-switch.js";
import "./shu-playback.js";
import "./shu-time-window.js";
import { AnnounceController } from "../controllers/announce-controller.js";
import { POLITENESS } from "../../domains/announcement.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** Each tap action's button of the toolbar: its symbol, whose word names it, and its page target. */
const TAP_ACTION_BUTTONS = SHU_TAP_ACTIONS.map((action) => ({ action, symbol: SHU_SYMBOLS[action], concern: pageConcern(`tap-action-${action}`) }));
/** The title of an action's control: its name, the event that applies it, after the one that primes it for a target where a press doesn't apply it, and the
 *  step whose products it presents, where it names one. */
const actionTitle = (named: string, action: TTapAction, primes: boolean): string => {
	const { event, step } = TAP_ACTION_RUNS[action];
	return `${named} (${primes ? `${TAP_ACTION_EVENT.TOGGLE} ${SYMBOLS.leadsTo.glyph} ` : ""}${event}${step === undefined ? "" : `, ${step}`})`;
};
/** What the toolbar's notice states after a copy. */
const COPY_NOTICE: Readonly<Record<TCopyResult, string>> = { copied: "Copied", empty: "There was no text to copy", refused: "The text couldn't be copied to the clipboard" };
const copiedNotice = (copied: TCopyResult, of: string | undefined): string => (of === undefined ? COPY_NOTICE[copied] : `${COPY_NOTICE[copied]} ${of}`);

export const CORNERS = Object.values(CORNER).filter((corner) => corner !== CORNER.COLUMN_ACTIONS && corner !== CORNER.VIEW_SETTINGS);
type TCorner = TPageDrawer;
/** The groups the steps a column offers are listed in, acts before reads. */
const COLUMN_ACTION_GROUPS = [
	{ asks: STEP_ASKS.act, legend: "Acts" },
	{ asks: STEP_ASKS.read, legend: "Reads" },
] as const;
const CLICK_AWAY = "click-away";
const POPOVER_GAP = 4;

/** How each corner's popover closes. A picker closes on a press away. Playback is a panel used beside the view (set the
 *  playback running, then open a node to see it at that moment), so only its own control closes it. A new corner states
 *  which it is. */
const CORNER_DISMISS: Record<TCorner, typeof CLICK_AWAY | "panel"> = {
	[CORNER.SETTINGS]: CLICK_AWAY,
	[CORNER.ACCESS]: CLICK_AWAY,
	[CORNER.PLAYBACK]: "panel",
	[CORNER.STATUS]: CLICK_AWAY,
	[CORNER.TAP_ACTIONS]: CLICK_AWAY,
	[CORNER.COLUMN_ACTIONS]: CLICK_AWAY,
	[CORNER.VIEW_SETTINGS]: CLICK_AWAY,
};

/** The control of the strip above which a corner stands where something elsewhere in the page opens it. */
const OPENS_AT: Partial<Record<TCorner, TShuConcern>> = { [CORNER.ACCESS]: SHU_CONCERNS["access-indicator"], [CORNER.PLAYBACK]: SHU_CONCERNS["time-offset"] };

/**
 * The time cursor's position along actuality: the moment it is at, out of actuality's length, "11/40s". A bare "11s"
 * doesn't show whether that is near the beginning or the end, which is the thing a reader wants from a readout
 * this small. "now" at the latest moment seen, since actuality doesn't have an upper bound for the fraction.
 */
export function timeOffsetLabel(cursor: number | null, firstEventTime: number, latestEventTime: number): string {
	if (cursor == null || cursor <= 0 || cursor >= latestEventTime) return "now";
	const at = spanOf(cursor - firstEventTime);
	const whole = spanOf(latestEventTime - firstEventTime);
	// One unit for both halves, so the two numbers can be read against each other.
	return at.unit === whole.unit ? `${at.n}/${whole.n}${whole.unit}` : `${Math.round((cursor - firstEventTime) / 1000)}/${Math.round((latestEventTime - firstEventTime) / 1000)}s`;
}

/** The time cursor's position along actuality in words, which the log corner's accessible name and tooltip state: its latest
 *  moment, or the moment out of actuality's length, "11s of actuality's 40s". */
export function timeOffsetDescription(cursor: number | null, firstEventTime: number, latestEventTime: number): string {
	if (cursor === null || cursor <= 0 || cursor >= latestEventTime) return LATEST_MOMENT;
	return `${spanSaid(cursor - firstEventTime)} of actuality's ${spanSaid(latestEventTime - firstEventTime)}`;
}

/** The description of actuality's latest moment, where the time cursor follows actuality. */
const LATEST_MOMENT = "actuality's latest moment";

/** The time offset the strip shows for a cursor, as its short label and its description: `now` at the live edge, and its
 *  position along actuality otherwise. Actuality's span is read off the shared event log without registering a window, since the
 *  strip is mounted for the whole session and a window it held would load all of actuality and pin it there. */
function timeOffsetOf(cursor: number | null): TTimeOffset {
	if (cursor === null || cursor <= 0) return LIVE_OFFSET;
	const { first, last } = actualitySpan();
	return { label: timeOffsetLabel(cursor, first, last), described: timeOffsetDescription(cursor, first, last) };
}

/** The time offset as the log corner shows it, and as its accessible name and tooltip describe it. */
export type TTimeOffset = { label: string; described: string };
const LIVE_OFFSET: TTimeOffset = { label: "now", described: LATEST_MOMENT };

// U-DECISION: the log corner's accessible name starts with the label it shows and then describes the moment in words, so a reader
// who speaks the visible label reaches the control (WCAG 2.5.3, axe's label-content-name-mismatch).
/** The log corner's accessible name: the label it shows, then the log at the moment the label describes. */
export const timeOffsetName = (offset: TTimeOffset): string => `${offset.label}: the log at ${offset.described}`;

/** What the log corner states: the page's window of time where the route states one, whose end the time cursor shares, else the time offset. */
function timeStated(offset: TTimeOffset): { label: string; name: string; title: string } {
	const stated = pageWindowSaid();
	if (stated === undefined) return { label: offset.label, name: timeOffsetName(offset), title: `Actuality's time: ${offset.described}.` };
	const { label, said } = stated;
	return { label, name: `${label}: the page shows ${said}`, title: `The page shows ${said}.` };
}

/** What the corners read from the page strip: where a popover opens and the pane a key names. */
type TPageStripCornersDeps = {
	/** The top edge a popover opens above: the strip's, or an open docked pane's above it, whose input line it keeps clear. */
	anchorTop: () => number;
	pane: (key: string) => ShuColumnPane | null;
};

export class PageStripCorners implements ReactiveController {
	readonly #host: TControllerHost;
	readonly #deps: TPageStripCornersDeps;
	/** What this page holds, whose counts the access indicator's title states: read as a reader first points at the indicator, and by the panel while it is open, so a page nobody asks makes no
	 *  read of it. */
	readonly #holdings: HoldingsController;
	/** The tap notice, announced politely as it changes. */
	readonly #notice: AnnounceController;
	get #open(): TCorner | null {
		return pageDrawer.get();
	}
	set #open(corner: TCorner | null) {
		pageDrawer.set(corner);
	}
	#status = "";
	/** What the page holds as last read, or undefined before that and where the page may not read it. */
	#held: THoldingCounts | undefined;
	/** The counts of the records of each type that states its status, which state what awaits the reader's decision. */
	readonly #targets: TargetCountsController;
	#timeOffset: TTimeOffset = LIVE_OFFSET;
	#unsubTapAction?: () => void;
	#unsubDrawer?: () => void;
	#unsubColumn?: () => void;
	#unsubRegistry?: () => void;
	#trigger: HTMLElement | null = null;
	/** The last pointer press on the page, and where along its control a menu opened by it stands while it is open. */
	#lastPress: { x: number; path: EventTarget[] } | null = null;
	#pressedX: number | null = null;
	#viewDrawer: Extract<TViewDrawerUpdate, { shown: true }> | null = null;
	/** The line an open drawer stands beside, with what ends the drawer's following of that line's size. */
	#followed: { line: Element; stop: () => void } | null = null;
	readonly #observers: ObserverController;

	constructor(host: TControllerHost, deps: TPageStripCornersDeps) {
		this.#host = host;
		this.#deps = deps;
		this.#holdings = new HoldingsController(host, { ended: (outcome) => this.#setHeld(outcome.ok ? outcome.value : undefined), follows: false });
		this.#observers = new ObserverController(host);
		this.#targets = new TargetCountsController(host, LEVEL_ALONE);
		this.#notice = new AnnounceController(host, POLITENESS.polite);
		host.addController(this);
	}

	hostConnected(): void {
		if (this.#open === CORNER.VIEW_SETTINGS && this.#viewDrawer === null) this.#open = null;
		this.#unsubTapAction = getPageTapAction().state.subscribe(() => this.#host.requestUpdate());
		this.#unsubDrawer = pageDrawer.subscribe(() => {
			if (this.#open !== CORNER.COLUMN_ACTIONS) columnActionsPane.set(null);
			if (this.#viewDrawer !== null && this.#open !== CORNER.VIEW_SETTINGS) {
				const drawer = this.#viewDrawer;
				this.#viewDrawer = null;
				drawer.close();
			}
			if (this.#open === null) this.#hidePopover();
			this.#host.requestUpdate();
		});
		this.#unsubColumn = columnActionsPane.subscribe(() => this.#host.requestUpdate());
		document.addEventListener("pointerdown", this.#onDocumentPress, true);
		document.addEventListener("keydown", this.#onDocumentKey);
		document.addEventListener(SHU_EVENT.STATE_CHANGE, this.#onColumnState);
		document.addEventListener(SHU_EVENT.VIEW_DRAWER, this.#onViewDrawer);
		this.#host.addEventListener(HOLDINGS_READ, this.#onHoldings);
		// The targets are followed as the registry holds actuality's concerns, which a page reads after the strip connects.
		this.#unsubRegistry = followCatalog(this.#followTargets);
		this.#followTargets();
	}

	hostDisconnected(): void {
		if (this.#open === CORNER.COLUMN_ACTIONS) pageDrawer.set(null);
		this.#unsubTapAction?.();
		this.#unsubDrawer?.();
		this.#unsubColumn?.();
		this.#unsubRegistry?.();
		this.#viewDrawer?.close();
		this.#viewDrawer = null;
		this.#unfollow();
		document.removeEventListener("pointerdown", this.#onDocumentPress, true);
		document.removeEventListener("keydown", this.#onDocumentKey);
		document.removeEventListener(SHU_EVENT.STATE_CHANGE, this.#onColumnState);
		document.removeEventListener(SHU_EVENT.VIEW_DRAWER, this.#onViewDrawer);
		this.#host.removeEventListener(HOLDINGS_READ, this.#onHoldings);
	}

	get openCorner(): TCorner | null {
		return this.#open;
	}

	hostUpdated(): void {
		// A remedy opens the authority panel from elsewhere in the page, and a notice opens the setting of the window of time, so each shows above its own control.
		const opensAt = this.#open === null ? undefined : OPENS_AT[this.#open];
		if (opensAt !== undefined && this.#trigger === null && this.#host.isConnected) return this.#show(this.#stripControl(opensAt));
		if (this.#open !== CORNER.COLUMN_ACTIONS) return;
		const pane = this.#columnPane();
		if (pane === null) return this.close();
		void pane.updateComplete.then(() => {
			if (!this.#host.isConnected || this.#open !== CORNER.COLUMN_ACTIONS || this.#columnPane() !== pane) return;
			const control = columnActionsControl(pane);
			if (control === null) throw new Error("the pane has no control that opens its column actions, so the column actions can't be shown");
			this.#show(control);
		});
	}

	/** Display something on the strip, in full in the status popover. */
	setStatus(message: string): void {
		this.#status = message;
		this.#host.requestUpdate();
	}

	/** Show how far along actuality the time cursor is. */
	showTime(cursor: number | null): void {
		const offset = timeOffsetOf(cursor);
		if (offset.label === this.#timeOffset.label && offset.described === this.#timeOffset.described) return;
		this.#timeOffset = offset;
		this.#host.requestUpdate();
	}

	/** Open a corner's popover, closing any other, or close it when it is the one open. The click is the corner's own,
	 *  so it does not reach the strip around it. */
	toggle(corner: TCorner): (e: Event) => void {
		return (e: Event) => {
			e.stopPropagation();
			this.#toggleAt(corner, e.currentTarget as HTMLElement);
		};
	}

	#toggleAt(corner: TCorner, control: HTMLElement): void {
		if (this.#open === corner) return this.close();
		this.#open = corner;
		this.#host.requestUpdate();
		void this.#host.updateComplete.then(() => {
			if (this.#host.isConnected && this.#open === corner) this.#show(control);
		});
	}

	close(): void {
		this.#open = null;
	}

	/** Places the open drawer again each time `line` changes size, such as a text input growing as the reader types or the strip narrowing with its window, so the drawer
	 *  stays clear of it and whole. */
	#follow(line: Element): void {
		if (this.#followed?.line === line) return;
		this.#unfollow();
		this.#followed = {
			line,
			stop: this.#observers.resizes(line, () => {
				if (this.#open !== null && this.#trigger !== null) this.#show(this.#trigger);
			}),
		};
	}

	#unfollow(): void {
		this.#followed?.stop();
		this.#followed = null;
	}

	#hidePopover(): void {
		this.#unfollow();
		const popover = this.#popover();
		const returnFocus = popover?.contains(this.#host.renderRoot.querySelector(":focus"));
		if (popover?.matches(":popover-open")) popover.hidePopover();
		if (returnFocus) this.#trigger?.focus();
		this.#trigger = null;
		this.#lastPress = null;
		this.#host.requestUpdate();
	}

	/** The time offset opens the log, whose rail is where a reader moves through actuality: minimized where it is not open,
	 *  and left as the reader has it where it is. It also opens playback, the controls a rail cannot offer. */
	onTimeOffsetClick = (e: Event): void => {
		const tag = SHU_TAG.MONITOR_COLUMN;
		requestPane({ paneType: "component", tag, label: SHU_VIEW_TITLE.monitor, ...(showsPane(tag) ? {} : { flag: "min" as const }) });
		this.toggle(CORNER.PLAYBACK)(e);
	};

	/** The one popover the corners share, its content that of the corner open. The permissions extensions are mounted
	 *  whether or not it is open, since an extension that exists only once the panel opens cannot indicate there is something
	 *  in it to open it for; they are shown with the access panel. */
	popoverTemplate(): TemplateResult {
		const content =
			this.#open === CORNER.VIEW_SETTINGS
				? this.#viewSettingsTemplate()
				: this.#open === CORNER.SETTINGS
					? settingsAreaTpl(PAGE_SETTINGS_TITLE, html`<shu-theme-switch></shu-theme-switch>`)
					: this.#open === CORNER.PLAYBACK
						? html`${settingsAreaTpl(PHRASE.timeWindow.said, html`<shu-time-window></shu-time-window>`)}${settingsAreaTpl("Playback", html`<shu-playback></shu-playback>`)}`
						: this.#open === CORNER.STATUS
							? html`<p class="status-full" data-copy=${this.#status}>${this.#status}</p>`
							: this.#open === CORNER.TAP_ACTIONS
								? this.#tapActionsTemplate(false)
								: this.#open === CORNER.COLUMN_ACTIONS
									? this.#tapActionsTemplate(true)
									: this.#open === CORNER.ACCESS
										? html`<shu-permissions .awaiting=${this.#awaiting.count} .awaitingRef=${this.#awaiting.ref}></shu-permissions>`
										: nothing;
		const extensions = safeHTML(customElementsHtml(catalog().extensionTags(PERMISSIONS_SLOT)));
		// A manual popover, so it stays put on a press elsewhere; the dismiss rule above closes the pickers. The click does
		// not reach the strip.
		return html`<div class="corner-popover" popover="manual" data-concern=${this.#open === CORNER.PLAYBACK ? SHU_CONCERNS["playback-popover"] : nothing} @click=${(e: Event) => e.stopPropagation()}>${content}
			<div class="permissions-extensions" ?hidden=${this.#open !== CORNER.ACCESS}>${extensions}</div>
		</div>`;
	}

	#viewSettingsTemplate(): TemplateResult {
		if (this.#viewDrawer === null) throw new Error("the view settings drawer was opened while no view is connected to supply its settings");
		return settingsAreaTpl(this.#viewDrawer.title, this.#viewDrawer.content());
	}

	#onViewDrawer = (event: Event): void => {
		const drawer = (event as CustomEvent<TViewDrawerUpdate>).detail;
		if (!drawer.shown) {
			if (this.#viewDrawer?.from === drawer.from) this.close();
			return;
		}
		if (this.#viewDrawer?.from !== drawer.from) this.#viewDrawer?.close();
		this.#viewDrawer = drawer;
		this.#open = CORNER.VIEW_SETTINGS;
		this.#host.requestUpdate();
		void this.#host.updateComplete.then(() => {
			if (this.#host.isConnected && drawer.owner.isConnected && this.#viewDrawer === drawer && this.#open === CORNER.VIEW_SETTINGS) this.#show(drawer.control);
		});
	};

	/** The status on the strip, shown while there is one, which opens its full text. */
	statusTemplate(): TemplateResult {
		return html`<button class="text status-area" style=${this.#status ? "" : "display:none"} ${controlState(ARIA_PARTS.expanded, this.#open === CORNER.STATUS)}
			title="what this shows, in full" data-concern=${SHU_CONCERNS.status} @click=${this.toggle(CORNER.STATUS)}>${this.#status}</button>`;
	}

	/** The access indicator with what the reader holds and what awaits them, the time offset, and the drawer of tap actions
	 *  with the notice of the one primed and its cancel. */
	controlsTemplate(): TemplateResult {
		const level = appAccessLevel();
		const identity = identityNow();
		const access = accessLabel(identity, level);
		const awaiting = this.#awaiting.count;
		const time = timeStated(this.#timeOffset);
		const { primed, copied, of } = getPageTapAction().state.get();
		const primedLabel = primed === null ? undefined : SHU_SYMBOLS[primed].label;
		return html`<span class="corner-controls" data-tap-toolbar>
			${iconToggle({
				concern: pageConcern("page-settings"),
				symbol: SHU_SYMBOLS.settings,
				title: PAGE_SETTINGS_TITLE,
				expanded: this.#open === CORNER.SETTINGS,
				press: this.toggleSettings,
			})}
			<button class="access-indicator" ${labelledAs(`${access}: identity and permissions`)} ${controlState(ARIA_PARTS.expanded, this.#open === CORNER.ACCESS)}
				title=${accessSaid(identity, level, this.#held === undefined ? undefined : heldWithOpen(this.#held), awaiting)} ${pointedAt(CORNER.ACCESS, this.#readHeld)} data-concern=${SHU_CONCERNS["access-indicator"]} @click=${this.toggle(CORNER.ACCESS)}>${access}
				${awaiting > 0 ? html`<span class="awaiting-count">${awaiting}</span>` : nothing}</button>

			<button class="time-offset" ${labelledAs(time.name)} ${controlState(ARIA_PARTS.expanded, this.#open === CORNER.PLAYBACK)}
				title=${time.title} data-concern=${SHU_CONCERNS["time-offset"]} @click=${this.onTimeOffsetClick}>${time.label}</button>

			<span class="tap-actions" data-tap-toolbar>
				<button class="pane-icon tap-actions-toggle" ${labelledAs(SHU_SYMBOLS.tapActions.label)} title=${SHU_SYMBOLS.tapActions.label} ${controlState(ARIA_PARTS.expanded, this.#open === CORNER.TAP_ACTIONS)}
					${controlState(ARIA_PARTS.pressed, primed !== null)} data-concern=${SHU_CONCERNS["tap-actions-drawer"]} @click=${this.toggle(CORNER.TAP_ACTIONS)}>${primed === null ? SHU_SYMBOLS.tapActions.glyph : SHU_SYMBOLS[primed].glyph}</button>
				${
					primed === null
						? nothing
						: html`<button class="tap-cancel" ${labelledAs(`Cancel ${primedLabel}`)} title=${`Cancel ${primedLabel}, or press Escape`} data-concern=${SHU_CONCERNS["tap-action-cancel"]} @click=${(
								e: Event,
							) => {
								e.stopPropagation();
								getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.CLEAR });
							}}>${CANCEL_LABEL}</button>`
				}
				<span class="tap-notice" data-concern=${SHU_CONCERNS["tap-action-notice"]}>${this.#notice.holds(primed === null ? (copied === null ? "" : copiedNotice(copied, of)) : `${primedLabel}: press a target or focus it and press Enter (Shift repeats)`)}</span>
			</span>
		</span>`;
	}

	/** Column actions apply to the pane that opened them: its tap actions in one row, then the steps its view offers on what it shows, each
	 *  group (acts, reads) a list under them. Global tap actions remain selected until a target is pressed. */
	#tapActionsTemplate(column: boolean): TemplateResult {
		const { primed } = getPageTapAction().state.get();
		const pane = column ? this.#columnPane() : null;
		const offered = pane ? pane.columnActions() : [];
		const groups = [];
		for (const { asks, legend } of COLUMN_ACTION_GROUPS) {
			const actions = offered.filter((a) => a.asks === asks);
			groups.push(this.#columnActionsGroup(pane, legend, actions));
		}
		return html`<div class="tap-actions-menu"><span class="tap-actions-toolbar" ${roleOf("toolbar", column ? SHU_SYMBOLS.columnActions.label : SHU_SYMBOLS.tapActions.label)} data-tap-toolbar>
			${TAP_ACTION_BUTTONS.map(({ action, symbol, concern }) => {
				const columnTarget = column ? this.#columnTarget(action) : null;
				if (column && columnTarget === null) return nothing;
				const applied = columnTarget?.target instanceof ShuElement && columnTarget.target.isTapActionApplied(action);
				const named = applied ? `Undo ${symbol.label}` : symbol.label;
				if (column) return iconToggle({ concern, symbol, title: actionTitle(named, action, false), name: named, on: applied, press: () => this.#applyColumnAction(pane, action) });
				return html`<button class="pane-icon tap-action-btn" ${labelledAs(named)} title=${actionTitle(named, action, true)} ${controlState(ARIA_PARTS.pressed, primed === action)} data-concern=${concern.concern}
					@click=${(e: Event) => {
						e.stopPropagation();
						getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.TOGGLE, action });
						this.close();
					}}>${symbol.glyph}</button>`;
			})}
		</span>${groups}</div>`;
	}

	/** One group of the steps the column offers, as native buttons under its legend; a press closes the drawer first. */
	#columnActionsGroup(pane: ShuColumnPane | null, legend: string, actions: TColumnAction[]): TemplateResult | typeof nothing {
		if (pane === null || actions.length === 0) return nothing;
		return html`<fieldset><legend>${legend}</legend>${actions.map(
			(a) =>
				html`<button type="button" data-concern=${a.concern.concern} data-concern-key=${a.concern.key ?? nothing} @click=${(e: Event) => {
					if (this.#columnPane() !== pane) e.stopImmediatePropagation();
					this.close();
				}} ${stepControl(a.offered, { title: a.title }, a.act)}>${a.label}</button>`,
		)}</fieldset>`;
	}

	#columnPane(): ShuColumnPane | null {
		const key = columnActionsPane.get();
		const pane = key === null ? null : this.#deps.pane(key);
		return pane?.isConnected && pane.showsViewControls ? pane : null;
	}

	/** What the selected pane applies `action` to, by the path a press on the pane's title takes: its view, else the pane itself, or null where neither
	 *  supports the action, which the drawer then leaves out. */
	#columnTarget(action: TTapAction): { path: EventTarget[]; target: HTMLElement } | null {
		const pane = this.#columnPane();
		if (pane === null) return null;
		const path = [pane];
		const target = findTapTarget(path, action);
		return target === null ? null : { path, target };
	}

	#applyColumnAction(pane: ShuColumnPane | null, action: TTapAction): void {
		if (pane === null || this.#columnPane() !== pane) return this.close();
		const current = this.#columnTarget(action);
		if (current === null) throw new Error(`the column no longer offers the action ${action}. Choose one of the actions it offers now.`);
		getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.CLEAR });
		// Closed before applying, so an action that opens its own drawer, as settings does, keeps it open.
		this.close();
		applyTapTarget(current.path, current.target, action);
	}

	toggleSettings = (): void => {
		const control = this.#host.renderRoot.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["page-settings"]));
		if (control === null) throw new Error("the page strip hasn't rendered the control that opens the page settings, so the settings can't be opened yet");
		this.#toggleAt(CORNER.SETTINGS, control);
	};

	#setHeld(held: THoldingCounts | undefined): void {
		this.#held = held;
		this.#host.requestUpdate();
	}

	/** Follows the types the catalog declares, once the page holds the catalog. */
	#followTargets = (): void => {
		if (hasCatalog()) this.#targets.follow(Object.keys(catalog().concerns.persisted));
	};

	// C-DECISION: a browser shows an element's title as it stood at the pointer's last move, so where the read ends after that, the title states the counts the next time a reader points here.
	/** Reads what the page holds as a reader first points at the access indicator, whose title states its counts. */
	#readHeld = (pointed: boolean): void => {
		if (pointed) this.#holdings.open();
	};

	#onHoldings = (e: Event): void => {
		this.#setHeld((e as CustomEvent<THoldingCounts>).detail);
	};

	/** What awaits the reader's decision: the records of any type that states its status as potential, so the mark shows before the
	 *  popover has been opened and leads to the type that holds them. */
	get #awaiting(): TAwaiting {
		return awaitingOf(this.#targets.counts);
	}

	/** The access indicator, above which the authority panel opens. Throws before the strip renders it. */
	#stripControl(concern: TShuConcern): HTMLElement {
		const control = this.#host.renderRoot.querySelector<HTMLElement>(concernSelector({ concern }));
		if (control === null) throw new Error(`the page strip hasn't rendered its control ${concern}, so what it opens has no place to open`);
		return control;
	}

	/** The popover the corners share, once rendered. */
	#popover(): HTMLElement | null {
		return this.#host.renderRoot.querySelector<HTMLElement>(".corner-popover");
	}

	/** A press outside the strip and the open picker's control closes the picker, and leaves a panel open. A tap action takes the
	 *  click of a press on a pane, so the press closes the picker. */
	#onDocumentPress = (e: Event): void => {
		const path = e.composedPath();
		if (e instanceof MouseEvent) this.#lastPress = { x: e.clientX, path };
		const pane = this.#open === CORNER.COLUMN_ACTIONS ? this.#columnPane() : null;
		const control = pane === null ? this.#trigger : columnActionsControl(pane);
		if (this.#open && CORNER_DISMISS[this.#open] === CLICK_AWAY && !path.includes(this.#host) && (control === null || !path.includes(control))) this.close();
	};

	#onColumnState = (e: Event): void => {
		if (this.#open === CORNER.COLUMN_ACTIONS && e.target instanceof Node && this.#columnPane()?.contains(e.target)) this.#host.requestUpdate();
	};

	/** Escape closes an open picker, as a press away does. */
	#onDocumentKey = (e: KeyboardEvent): void => {
		if (e.key === "Escape" && this.#open && CORNER_DISMISS[this.#open] === CLICK_AWAY) this.close();
	};

	/** Float a drawer beside its view control, or just above a page-strip control. */
	#show(control: HTMLElement): void {
		const popover = this.#popover();
		if (!popover) throw new Error("the page strip's rendered template has no corner popover to show a drawer in");
		if (this.#trigger !== control) this.#pressedX = this.#open === CORNER.COLUMN_ACTIONS && this.#lastPress?.path.includes(control) ? this.#lastPress.x : null;
		this.#trigger = control;
		const rect = control.getBoundingClientRect();
		// A menu a pointer opened stands just past its control at the point pressed, so the control stays clear to close it; opened from the
		// keyboard, it stands clear of its control's line.
		if (this.#pressedX !== null) return placeAtPress(popover, this.#pressedX, rect);
		if (this.#open === CORNER.COLUMN_ACTIONS || this.#open === CORNER.VIEW_SETTINGS) {
			// The drawer stands clear of the line that holds its control, which can be taller than the control, such as a line with a
			// growing text input beside it.
			const holder = control.parentElement ?? control;
			this.#follow(holder);
			const line = holder.getBoundingClientRect();
			const below = Math.max(0, window.innerHeight - line.bottom - POPOVER_GAP);
			const above = Math.max(0, line.top - POPOVER_GAP);
			const opensBelow = below >= above;
			const size = showUnplaced(popover, opensBelow ? below : above);
			// The edge beside the control is the one placed, so content that arrives after the drawer opens grows it away from the control.
			if (opensBelow) popover.style.top = `${line.bottom + POPOVER_GAP}px`;
			else popover.style.bottom = `${window.innerHeight - line.top + POPOVER_GAP}px`;
			popover.style.left = `${withinWidth(rect.left, size.width)}px`;
			return;
		}
		this.#follow(this.#host); // the strip spans the window, so a window that narrows places the drawer again
		const available = Math.max(0, Math.min(window.innerHeight, this.#deps.anchorTop()) - POPOVER_GAP);
		const size = showUnplaced(popover, available);
		popover.style.bottom = `${window.innerHeight - available}px`;
		popover.style.right = `${withinWidth(window.innerWidth - rect.right, size.width)}px`;
	}
}

/** The control that opens `pane`'s column actions, once the pane renders it. */
const columnActionsControl = (pane: ShuColumnPane): HTMLElement | null => pane.renderRoot.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["pane-actions"]));

/** Show `popover` with a corner at `x` just below `control`, or just above it where the popover doesn't fit below, and right of `x`, or left of it
 *  where the popover doesn't fit right of it. */
function placeAtPress(popover: HTMLElement, x: number, control: DOMRect): void {
	const below = Math.max(0, window.innerHeight - control.bottom - POPOVER_GAP);
	const above = Math.max(0, control.top - POPOVER_GAP);
	const size = showUnplaced(popover, Math.max(below, above));
	if (size.height <= below || below >= above) popover.style.top = `${control.bottom + POPOVER_GAP}px`;
	else popover.style.bottom = `${window.innerHeight - control.top + POPOVER_GAP}px`;
	popover.style.left = `${withinWidth(x + size.width <= window.innerWidth - POPOVER_GAP ? x : x - size.width, size.width)}px`;
}

/** Show `popover` at most `maxHeight` tall with each edge left to the layout, and return its size, by which it is then placed. */
function showUnplaced(popover: HTMLElement, maxHeight: number): DOMRect {
	popover.style.margin = "0";
	popover.style.inset = "auto";
	popover.style.maxHeight = `${maxHeight}px`;
	if (!popover.matches(":popover-open")) popover.showPopover();
	return popover.getBoundingClientRect();
}

/** The horizontal offset `offset` of a popover `width` wide, kept inside the viewport. */
function withinWidth(offset: number, width: number): number {
	return Math.max(POPOVER_GAP, Math.min(window.innerWidth - width - POPOVER_GAP, offset));
}
