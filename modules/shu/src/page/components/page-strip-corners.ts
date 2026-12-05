/**
 * The corner controls on the page strip and the one popover they open: the settings, the read access level with the
 * authority a reader holds, the time offset with actuality's playback, and the full text of the page's status. One corner
 * is open at a time. The popover floats in the top layer above the strip, so it doesn't cover a docked pane's input line.
 */
import { ARIA_PARTS } from "../../domains/aria.js";
import { controlState } from "./accessible-attributes.js";
import { html, nothing, type ReactiveController, type TemplateResult } from "lit";
import { customElementsHtml, safeHTML } from "../derivations/safe-html.js";
import { AccessQueryLevelSchema, type AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { AuthorityController } from "../controllers/authority-controller.js";
import { AWAITING_DECISION, PAGE_SETTINGS_TITLE, PERMISSIONS_SLOT, SHU_TAG, SHU_VIEW_TITLE } from "../../domains/elements.js";
import { actualitySpan } from "../client-cache/controllers/actuality-controller.js";
import { getUiExtensionTags } from "../controllers/catalog-controller.js";
import { PERMISSIONS_SUMMARY, summaryOf, type TPermissionsSummary } from "./shu-permissions.js";
import type { TControllerHost } from "./controller-host.js";
import { reportToRun } from "../controllers/client-log-controller.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { refOf, type TRef } from "../derivations/markdown.js";
import { requestPane, showsPane } from "../controllers/pane-controller.js";
import { SHU_EVENT, SHU_TAP_ACTION_ICONS, TAP_ACTIONS_DRAWER_ICON, type TTapAction } from "../../domains/elements.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";
import { getPageTapAction, TAP_ACTION_EVENT, TAP_ACTION_RUNS, type TCopyResult } from "../controllers/tap-action-controller.js";
import { pageDrawer } from "../controllers/page-cell-controller.js";
import { COLUMN_ACTIONS_LABEL, PAGE_DRAWER as CORNER, type TPageDrawer } from "../domains/settings.js";
import { applyTapTarget, findTapTarget, ShuElement, type TColumnAction } from "./shu-element.js";
import { STEP_ASKS } from "@haibun/core/lib/domains/hypermedia.js";
import { iconToggle } from "./styles.js";
import type { TViewDrawerUpdate } from "../controllers/view-drawer-controller.js";
import type { ShuColumnPane } from "./shu-column-pane.js";
import "./shu-theme-switch.js";
import "./shu-playback.js";
import { AnnounceController } from "../controllers/announce-controller.js";
import { POLITENESS } from "../../domains/announcement.js";

/** Each tap action's name on its toolbar button, and its test id. */
const TAP_ACTION_BUTTONS: ReadonlyArray<{ action: TTapAction; label: string; testId: string }> = [
	{ action: "close", label: "Close", testId: SHU_TEST_IDS.TAP_ACTIONS.CLOSE },
	{ action: "minimize", label: "Minimize", testId: SHU_TEST_IDS.TAP_ACTIONS.MINIMIZE },
	{ action: "maximize", label: "Maximize", testId: SHU_TEST_IDS.TAP_ACTIONS.MAXIMIZE },
	{ action: "settings", label: "Settings", testId: SHU_TEST_IDS.TAP_ACTIONS.SETTINGS },
	{ action: "pin", label: "Pin", testId: SHU_TEST_IDS.TAP_ACTIONS.PIN },
	{ action: "position", label: "Position", testId: SHU_TEST_IDS.TAP_ACTIONS.POSITION },
	{ action: "copy", label: "Copy", testId: SHU_TEST_IDS.TAP_ACTIONS.COPY },
	{ action: "inspect", label: "Inspect", testId: SHU_TEST_IDS.TAP_ACTIONS.INSPECT },
];
/** The title of a tap action's control: its name, the event that applies it, and the step whose products it presents, where it names one. */
const tapActionTitle = (named: string, action: TTapAction): string => {
	const { event, step } = TAP_ACTION_RUNS[action];
	return `${named} (${TAP_ACTION_EVENT.TOGGLE} → ${event}${step === undefined ? "" : `, ${step}`})`;
};
/** What the toolbar's notice states after a copy. */
const COPY_NOTICE: Readonly<Record<TCopyResult, string>> = { copied: "Copied", empty: "The view didn't hold text to copy", refused: "The clipboard didn't take the text" };

export const CORNERS = Object.values(CORNER).filter((corner) => corner !== CORNER.COLUMN_ACTIONS && corner !== CORNER.VIEW_SETTINGS);
type TCorner = TPageDrawer;
/** The groups the steps a column offers are listed in, acts before reads. */
const COLUMN_ACTION_GROUPS = [
	{ asks: STEP_ASKS.act, legend: "Acts" },
	{ asks: STEP_ASKS.read, legend: "Reads" },
] as const;
const CLICK_AWAY = "click-away";
/** The test id of the access indicator, after the strip's prefix. */
const ACCESS_INDICATOR = "access-indicator";
const TAP_ACTIONS_LABEL = "Tap actions";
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

/** What an extension in the permissions area reports awaits the reader's decision: how many, and the reference that leads
 *  to them. */
type TAwaiting = { count: number; ref: TRef | null };

/** The awaiting mark an event's detail states, or null for a detail whose count is not a number, which doesn't state a mark.
 *  A count below zero is zero, and a reference of a kind a ref cannot open isn't a reference. */
export function awaitingOf(detail: { count?: unknown; kind?: string; target?: Record<string, unknown> } | undefined): TAwaiting | null {
	const count = Number(detail?.count ?? 0);
	if (!Number.isFinite(count)) return null;
	const ref = refOf(detail?.kind, detail?.target);
	return { count: Math.max(0, count), ref: ref === undefined ? null : ref };
}

/** A span in seconds or minutes, whichever reads shorter. */
const spanLabel = (ms: number): { n: number; unit: "s" | "m" } => {
	const seconds = Math.max(0, Math.round(ms / 1000));
	return seconds < 60 ? { n: seconds, unit: "s" } : { n: Math.round(seconds / 60), unit: "m" };
};

/**
 * The time cursor's position along actuality: the moment it is at, out of actuality's length, "11/40s". A bare "11s"
 * doesn't show whether that is near the beginning or the end, which is the thing a reader wants from a readout
 * this small. "now" at the latest moment seen, since actuality doesn't have an upper bound for the fraction.
 */
export function timeOffsetLabel(cursor: number | null, firstEventTime: number, latestEventTime: number): string {
	if (cursor == null || cursor <= 0 || cursor >= latestEventTime) return "now";
	const at = spanLabel(cursor - firstEventTime);
	const whole = spanLabel(latestEventTime - firstEventTime);
	// One unit for both halves, so the two numbers can be read against each other.
	return at.unit === whole.unit ? `${at.n}/${whole.n}${whole.unit}` : `${Math.round((cursor - firstEventTime) / 1000)}/${whole.n * 60}s`;
}

/** The time cursor's position along actuality in words, which the log corner's accessible name and tooltip state: its latest
 *  moment, or the moment out of actuality's length, "11s of actuality's 40s". */
export function timeOffsetDescription(cursor: number | null, firstEventTime: number, latestEventTime: number): string {
	if (cursor === null || cursor <= 0 || cursor >= latestEventTime) return LATEST_MOMENT;
	const at = spanLabel(cursor - firstEventTime);
	const whole = spanLabel(latestEventTime - firstEventTime);
	return at.unit === whole.unit ? `${at.n}${at.unit} of actuality's ${whole.n}${whole.unit}` : `${Math.round((cursor - firstEventTime) / 1000)}s of actuality's ${whole.n}m`;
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

/** What the corners read from the page strip: its test-id prefix, and the read access level and how to change it. */
type TPageStripCornersDeps = {
	testIdPrefix: () => string;
	/** The top edge a popover opens above: the strip's, or an open docked pane's above it, whose input line it keeps clear. */
	anchorTop: () => number;
	readLevel: () => string;
	setReadLevel: (level: AccessQueryLevel) => void;
	/** The active pane, whose state names each tap action. */
	activePane: () => ShuColumnPane | null;
};

export class PageStripCorners implements ReactiveController {
	readonly #host: TControllerHost;
	readonly #deps: TPageStripCornersDeps;
	/** What this reader holds and how many principals this deployment holds: the access indicator shows both beside the level. */
	readonly #authority: AuthorityController;
	/** The tap notice, announced politely as it changes. */
	readonly #notice: AnnounceController;
	get #open(): TCorner | null {
		return pageDrawer.get();
	}
	set #open(corner: TCorner | null) {
		pageDrawer.set(corner);
	}
	#status = "";
	#summary: TPermissionsSummary = { holds: 0, principals: 0 };
	#awaiting: TAwaiting = { count: 0, ref: null };
	#timeOffset: TTimeOffset = LIVE_OFFSET;
	#unsubTapAction?: () => void;
	#unsubDrawer?: () => void;
	#trigger: HTMLElement | null = null;
	#viewDrawer: Extract<TViewDrawerUpdate, { shown: true }> | null = null;

	constructor(host: TControllerHost, deps: TPageStripCornersDeps) {
		this.#host = host;
		this.#deps = deps;
		this.#authority = new AuthorityController(host);
		this.#notice = new AnnounceController(host, POLITENESS.polite);
		host.addController(this);
	}

	hostConnected(): void {
		if (this.#open === CORNER.VIEW_SETTINGS && this.#viewDrawer === null) this.#open = null;
		this.#unsubTapAction = getPageTapAction().state.subscribe(() => this.#host.requestUpdate());
		this.#unsubDrawer = pageDrawer.subscribe(() => {
			if (this.#viewDrawer !== null && this.#open !== CORNER.VIEW_SETTINGS) {
				const drawer = this.#viewDrawer;
				this.#viewDrawer = null;
				drawer.close();
			}
			if (this.#open === null) this.#hidePopover();
			this.#host.requestUpdate();
		});
		document.addEventListener("pointerdown", this.#onDocumentPress, true);
		document.addEventListener("keydown", this.#onDocumentKey);
		document.addEventListener(SHU_EVENT.STATE_CHANGE, this.#onColumnState);
		document.addEventListener(SHU_EVENT.VIEW_DRAWER, this.#onViewDrawer);
		// An extension in the permissions area reports what awaits from anywhere in the page, so the mark shows before the
		// popover has been opened.
		document.addEventListener(AWAITING_DECISION, this.#onAwaiting);
		this.#host.addEventListener(PERMISSIONS_SUMMARY, this.#onSummary);
		// Read once so the numbers are there before the panel is opened, and taken from the panel after, since the panel
		// reads again whenever what holds changes.
		void this.#authority
			.read()
			.then((held) => this.#setSummary(summaryOf(held)))
			.catch((err: unknown) => reportToRun("error", SHU_TAG.PAGE_STRIP, `what this page holds was not read: ${errorDetail(err)}`));
	}

	hostDisconnected(): void {
		this.#unsubTapAction?.();
		this.#unsubDrawer?.();
		this.#viewDrawer?.close();
		this.#viewDrawer = null;
		document.removeEventListener("pointerdown", this.#onDocumentPress, true);
		document.removeEventListener("keydown", this.#onDocumentKey);
		document.removeEventListener(SHU_EVENT.STATE_CHANGE, this.#onColumnState);
		document.removeEventListener(SHU_EVENT.VIEW_DRAWER, this.#onViewDrawer);
		document.removeEventListener(AWAITING_DECISION, this.#onAwaiting);
		this.#host.removeEventListener(PERMISSIONS_SUMMARY, this.#onSummary);
	}

	get openCorner(): TCorner | null {
		return this.#open;
	}

	hostUpdated(): void {
		// A remedy opens the authority panel from elsewhere in the page, so the panel shows above its own indicator.
		if (this.#open === CORNER.ACCESS && this.#trigger === null && this.#host.isConnected) return this.#show(this.#accessIndicator());
		if (this.#open !== CORNER.COLUMN_ACTIONS) return;
		const pane = this.#deps.activePane();
		if (pane === null) return this.close();
		void pane.updateComplete.then(() => {
			if (!this.#host.isConnected || this.#open !== CORNER.COLUMN_ACTIONS || this.#deps.activePane() !== pane) return;
			const control = pane.renderRoot.querySelector<HTMLElement>(`[data-testid="${SHU_TEST_IDS.COLUMN_PANE.ACTIONS}"]`);
			if (control === null) throw new Error("Column actions require the active pane's opening control");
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

	#hidePopover(): void {
		const popover = this.#popover();
		const returnFocus = popover?.contains(this.#host.renderRoot.querySelector(":focus"));
		if (popover?.matches(":popover-open")) popover.hidePopover();
		if (returnFocus) this.#trigger?.focus();
		this.#trigger = null;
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
		const prefix = this.#deps.testIdPrefix();
		const content =
			this.#open === CORNER.VIEW_SETTINGS
				? this.#viewSettingsTemplate()
				: this.#open === CORNER.SETTINGS
					? html`<shu-theme-switch></shu-theme-switch>`
					: this.#open === CORNER.PLAYBACK
						? html`<shu-playback></shu-playback>`
						: this.#open === CORNER.STATUS
							? html`<p class="status-full" data-copy=${this.#status}>${this.#status}</p>`
							: this.#open === CORNER.TAP_ACTIONS
								? this.#tapActionsTemplate(false)
								: this.#open === CORNER.COLUMN_ACTIONS
									? this.#tapActionsTemplate(true)
									: this.#open === CORNER.ACCESS
										? html`<shu-permissions
								data-testid=${`${prefix}permissions`}
								.level=${this.#deps.readLevel()}
								.levels=${AccessQueryLevelSchema.options}
								.awaiting=${this.#awaiting.count}
								.awaitingRef=${this.#awaiting.ref}
								.onLevelChange=${(level: string) => this.#deps.setReadLevel(AccessQueryLevelSchema.parse(level))}
							></shu-permissions>`
										: nothing;
		const extensions = safeHTML(customElementsHtml(getUiExtensionTags(PERMISSIONS_SLOT)));
		// A manual popover, so it stays put on a press elsewhere; the dismiss rule above closes the pickers. The click does
		// not reach the strip.
		return html`<div class="corner-popover" popover="manual" data-testid=${this.#open ? `${prefix}${this.#open}-popover` : nothing} @click=${(e: Event) => e.stopPropagation()}>${content}
			<div class="permissions-extensions" ?hidden=${this.#open !== CORNER.ACCESS}>${extensions}</div>
		</div>`;
	}

	#viewSettingsTemplate(): TemplateResult {
		if (this.#viewDrawer === null) throw new Error("The view settings drawer requires a connected view's content");
		return html`<div class="view-settings">${this.#viewDrawer.content()}</div>`;
	}

	#onViewDrawer = (event: Event): void => {
		const drawer = (event as CustomEvent<TViewDrawerUpdate>).detail;
		if (!drawer.shown) {
			if (this.#viewDrawer?.owner === drawer.owner) this.close();
			return;
		}
		if (this.#viewDrawer?.owner !== drawer.owner) this.#viewDrawer?.close();
		this.#viewDrawer = drawer;
		this.#open = CORNER.VIEW_SETTINGS;
		this.#host.requestUpdate();
		void this.#host.updateComplete.then(() => {
			if (this.#host.isConnected && drawer.owner.isConnected && this.#viewDrawer === drawer && this.#open === CORNER.VIEW_SETTINGS) this.#show(drawer.control);
		});
	};

	/** The status on the strip, shown while there is one, which opens its full text. */
	statusTemplate(): TemplateResult {
		return html`<button class="status-area" style=${this.#status ? "" : "display:none"} ${controlState(ARIA_PARTS.expanded, this.#open === CORNER.STATUS)}
			title="what this shows, in full" data-testid=${`${this.#deps.testIdPrefix()}status`} @click=${this.toggle(CORNER.STATUS)}>${this.#status}</button>`;
	}

	/** The access indicator with what the reader holds and what awaits them, the time offset, and the drawer of tap actions
	 *  with the notice of the one primed and its cancel. */
	controlsTemplate(): TemplateResult {
		const prefix = this.#deps.testIdPrefix();
		const level = this.#deps.readLevel();
		const { holds, principals } = this.#summary;
		const awaiting = this.#awaiting.count;
		const { primed, copied } = getPageTapAction().state.get();
		const primedLabel = primed === null ? undefined : TAP_ACTION_BUTTONS.find((b) => b.action === primed)?.label;
		return html`<span class="corner-controls" data-tap-toolbar>
			${iconToggle({
				id: `${prefix}${SHU_TEST_IDS.PAGE_STRIP.SETTINGS}`,
				glyph: SHU_TAP_ACTION_ICONS.settings,
				title: PAGE_SETTINGS_TITLE,
				expanded: this.#open === CORNER.SETTINGS,
				press: this.toggleSettings,
			})}
			<button class="pane-icon corner-toggle access-indicator ${awaiting > 0 ? "awaiting" : ""}" aria-label=${`Access ${level} +${holds}+${principals}`} ${controlState(ARIA_PARTS.expanded, this.#open === CORNER.ACCESS)}
				title=${`read access ${level}; ${holds} actions held, ${principals} principals${awaiting > 0 ? `; ${awaiting} awaiting your decision` : ""}`}
				data-testid=${`${prefix}${ACCESS_INDICATOR}`} @click=${this.toggle(CORNER.ACCESS)}>${level}
				${awaiting > 0 ? html`<span class="awaiting-count" title=${`${awaiting} awaiting your decision`}>${awaiting}</span>` : nothing}</button>

			<button class="pane-icon corner-toggle time-offset" aria-label=${timeOffsetName(this.#timeOffset)} ${controlState(ARIA_PARTS.expanded, this.#open === CORNER.PLAYBACK)}
				title=${`Actuality's time: ${this.#timeOffset.described}. A press opens the log, whose rail moves the time.`}
				data-testid=${`${prefix}time-offset`} @click=${this.onTimeOffsetClick}>${this.#timeOffset.label}</button>

			<span class="tap-actions" data-tap-toolbar>
				<button class="pane-icon corner-toggle tap-actions-toggle" aria-label=${TAP_ACTIONS_LABEL} title=${TAP_ACTIONS_LABEL} ${controlState(ARIA_PARTS.expanded, this.#open === CORNER.TAP_ACTIONS)}
					${controlState(ARIA_PARTS.pressed, primed !== null)} data-testid=${SHU_TEST_IDS.TAP_ACTIONS.DRAWER} @click=${this.toggle(CORNER.TAP_ACTIONS)}>${primed === null ? TAP_ACTIONS_DRAWER_ICON : SHU_TAP_ACTION_ICONS[primed]}</button>
				${
					primed === null
						? nothing
						: html`<button class="pane-icon corner-toggle tap-cancel" aria-label=${`Cancel ${primedLabel}`} title=${`Cancel ${primedLabel}, or press Escape`}
							data-testid=${SHU_TEST_IDS.TAP_ACTIONS.CANCEL} @click=${(e: Event) => {
								e.stopPropagation();
								getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.CLEAR });
							}}>cancel</button>`
				}
				<span class="tap-notice" data-testid=${SHU_TEST_IDS.TAP_ACTIONS.NOTICE}>${this.#notice.holds(primed === null ? (copied === null ? "" : COPY_NOTICE[copied]) : `${primedLabel}: press a target or focus it and press Enter (Shift repeats)`)}</span>
			</span>
		</span>`;
	}

	/** Column actions apply to the active pane: its tap actions, then the steps its view offers on what it shows, as acts and
	 *  reads. Global tap actions remain selected until a target is pressed. */
	#tapActionsTemplate(column: boolean): TemplateResult {
		const { primed } = getPageTapAction().state.get();
		const active = this.#deps.activePane();
		const view = column ? active?.columnView : undefined;
		const offered = view instanceof ShuElement ? view.columnActions() : [];
		return html`<span class="tap-actions-toolbar" role="toolbar" aria-label=${column ? COLUMN_ACTIONS_LABEL : TAP_ACTIONS_LABEL} data-tap-toolbar>
			${TAP_ACTION_BUTTONS.map(({ action, label, testId }) => {
				const columnTarget = column ? this.#columnTarget(action) : null;
				if (column && columnTarget === null) return nothing;
				const applied = columnTarget?.target instanceof ShuElement ? columnTarget.target.isTapActionApplied(action) : active?.isTapActionApplied(action);
				const named = applied ? `Undo ${label}` : label;
				if (column) return iconToggle({ id: testId, glyph: SHU_TAP_ACTION_ICONS[action], title: named, on: applied === true, press: () => this.#applyColumnAction(action) });
				return html`<button class="pane-icon tap-action-btn" aria-label=${named} title=${tapActionTitle(named, action)} ${controlState(ARIA_PARTS.pressed, primed === action)} data-testid=${testId}
					@click=${(e: Event) => {
						e.stopPropagation();
						getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.TOGGLE, action });
						this.close();
					}}>${SHU_TAP_ACTION_ICONS[action]}</button>`;
			})}
		</span>${COLUMN_ACTION_GROUPS.map(({ asks, legend }) =>
			this.#columnActionsGroup(
				legend,
				offered.filter((a) => a.asks === asks),
			),
		)}`;
	}

	/** One group of the steps the active column offers, as native buttons under its legend; a press closes the drawer first. */
	#columnActionsGroup(legend: string, actions: TColumnAction[]): TemplateResult | typeof nothing {
		if (actions.length === 0) return nothing;
		return html`<fieldset><legend>${legend}</legend>${actions.map(
			(a) =>
				html`<button type="button" data-testid=${a.testId} title=${a.title} @click=${() => {
					this.close();
					a.press();
				}}>${a.locked ? "🔒 " : ""}${a.label}</button>`,
		)}</fieldset>`;
	}

	#columnTarget(action: TTapAction): { path: EventTarget[]; target: HTMLElement } | null {
		const pane = this.#deps.activePane();
		if (pane === null) return null;
		const view = pane.columnView;
		const path = action === "copy" && view !== undefined ? [view, pane] : [pane];
		const target = findTapTarget(path, action);
		return target === null ? null : { path, target };
	}

	#applyColumnAction(action: TTapAction): void {
		const current = this.#columnTarget(action);
		if (current === null) throw new Error(`The active column no longer accepts ${action}; select its available action`);
		getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.CLEAR });
		// Closed before applying, so an action that opens its own drawer, as settings does, keeps it open.
		this.close();
		applyTapTarget(current.path, current.target, action);
	}

	toggleSettings = (): void => {
		const control = this.#host.renderRoot.querySelector<HTMLElement>(`[data-testid="${this.#deps.testIdPrefix()}${SHU_TEST_IDS.PAGE_STRIP.SETTINGS}"]`);
		if (control === null) throw new Error("Page settings require their opening control; render the page strip's controls first");
		this.#toggleAt(CORNER.SETTINGS, control);
	};

	#setSummary(summary: TPermissionsSummary): void {
		this.#summary = summary;
		this.#host.requestUpdate();
	}

	#onSummary = (e: Event): void => {
		this.#setSummary((e as CustomEvent<TPermissionsSummary>).detail);
	};

	#onAwaiting = (e: Event): void => {
		const awaiting = awaitingOf((e as CustomEvent).detail);
		if (!awaiting) return;
		this.#awaiting = awaiting;
		this.#host.requestUpdate();
	};

	/** The access indicator, above which the authority panel opens. Throws before the strip renders it. */
	#accessIndicator(): HTMLElement {
		const indicator = this.#host.renderRoot.querySelector<HTMLElement>(`[data-testid="${this.#deps.testIdPrefix()}${ACCESS_INDICATOR}"]`);
		if (indicator === null) throw new Error("The authority panel opens above the access indicator, which the page strip doesn't render");
		return indicator;
	}

	/** The popover the corners share, once rendered. */
	#popover(): HTMLElement | null {
		return this.#host.renderRoot.querySelector<HTMLElement>(".corner-popover");
	}

	/** A press outside the strip closes an open picker, and leaves a panel open. A tap action takes the click of a press on a
	 *  pane, so the press closes the picker. */
	#onDocumentPress = (e: Event): void => {
		const path = e.composedPath();
		if (this.#open === CORNER.COLUMN_ACTIONS && path.some((node) => node instanceof Element && node.localName === SHU_TAG.COLUMN_PANE)) return;
		if (this.#open && CORNER_DISMISS[this.#open] === CLICK_AWAY && !path.includes(this.#host) && (this.#trigger === null || !path.includes(this.#trigger))) this.close();
	};

	#onColumnState = (e: Event): void => {
		if (this.#open === CORNER.COLUMN_ACTIONS && e.target instanceof Node && this.#deps.activePane()?.contains(e.target)) this.#host.requestUpdate();
	};

	/** Escape closes an open picker, as a press away does. */
	#onDocumentKey = (e: KeyboardEvent): void => {
		if (e.key === "Escape" && this.#open && CORNER_DISMISS[this.#open] === CLICK_AWAY) this.close();
	};

	/** Float a drawer beside its view control, or just above a page-strip control. */
	#show(control: HTMLElement): void {
		const popover = this.#popover();
		if (!popover) throw new Error("page-strip: corner popover missing from the rendered template");
		this.#trigger = control;
		const rect = control.getBoundingClientRect();
		if (this.#open === CORNER.COLUMN_ACTIONS || this.#open === CORNER.VIEW_SETTINGS) {
			const below = Math.max(0, window.innerHeight - rect.bottom - POPOVER_GAP);
			const above = Math.max(0, rect.top - POPOVER_GAP);
			const opensBelow = below >= above;
			const size = showUnplaced(popover, opensBelow ? below : above);
			popover.style.top = `${opensBelow ? rect.bottom + POPOVER_GAP : rect.top - POPOVER_GAP - Math.min(size.height, above)}px`;
			popover.style.left = `${withinWidth(rect.left, size.width)}px`;
			return;
		}
		const available = Math.max(0, Math.min(window.innerHeight, this.#deps.anchorTop()) - POPOVER_GAP);
		const size = showUnplaced(popover, available);
		popover.style.bottom = `${window.innerHeight - available}px`;
		popover.style.right = `${withinWidth(window.innerWidth - rect.right, size.width)}px`;
	}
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
