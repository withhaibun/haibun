/**
 * <shu-client-cache-column>: what this page caches of actuality, as it stands: each actuality source (one per level read) with
 * its extent, the index spans it caches and the shared cursor's row in it; what the live stream has delivered since the
 * view opened, by level; the actualities the device holds; every IndexedDB database of the origin with its stores and
 * their counts; and how full each database's graph is. It doesn't request data from the server: a source is listed once
 * a view has read its level, and the store is read as it is. A reader makes one change here, which is to delete an actuality
 * this device holds. It follows everything that moves: each source as it is made and as it changes, every live batch,
 * the cursor, and shows the change at once; the device is read again after changes at a bounded cadence, since reading
 * it is slower than the stream. Every value carries its own page target (`shu:client-cache-…`), so this one view is the
 * source of a feature's cache facts. It also reports the origin of the server's registry the page runs on: the server,
 * or the device's copy when the server did not respond.
 */
import { pageConcern, SHU_CONCERNS, type TPageConcern } from "../../../domains/concern-targets.js";
import { CLIENT_CACHE_SECTION, SHU_TAG, type TClientCacheSection } from "../../../domains/elements.js";
import { ClientCacheColumnSchema } from "../../../domains/schemas.js";
import { defineElement } from "../../controllers/element-controller.js";
import { html, css, nothing, type TemplateResult } from "lit";
import { ShuElement, type TLinkedData } from "../../components/shu-element.js";
import { disclosure, listWith, shuBaseStyles } from "../../components/styles.js";
import { subscribeBatchedEvents } from "../../controllers/event-stream-controller.js";
import { rowAtCursor, timedRows, type Range } from "../../derivations/rail.js";
import { EventLevelSchema, HAIBUN_LOG_LEVELS, EVENT_TYPE } from "@haibun/core/lib/domains/protocol.js";
import { registryOrigin } from "../../controllers/registry-controller.js";
import { serverLastRespondedAt } from "../../controllers/conduit-controller.js";
import { emptyOrLoading, emptyState } from "../../components/empty-state.js";
import { actualityStepsNext } from "../../components/actuality-states.js";
import { atLiveEdge, actualityReadingAt, actualitySources, subscribeActualitySources, type ActualitySource } from "../controllers/actuality-controller.js";
import { actualityOf } from "@haibun/core/lib/seq-path.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { labelledAs } from "../../components/accessible-attributes.js";
import { readPageAgain, type TPageRefusal } from "../../domains/refusal.js";
import "../../components/shu-refusal.js";
import { actualitiesHeld, deleteActuality, FEATURES_READ, readHeldActuality, type THeldActuality } from "../controllers/held-actualities-controller.js";
import {
	CACHE_SHAPE,
	currentActualityFeature,
	deviceSummary,
	followDeviceWrites,
	graphSaturations,
	pageDeviceStore,
	subscribeActualityFeatureSwitch,
	type TGraphSaturation,
	type TIdbDatabaseSummary,
	type TStoredRegistry,
} from "../controllers/device-controller.js";
import { renderedAt } from "../derivations/rendered-rows.js";
import { ClockController } from "../../controllers/clock-controller.js";
import { TimelineViewController } from "../../controllers/timeline-view-controller.js";
import { AS_NOTE } from "@haibun/core/lib/domains/vocabularies.js";
import { LoadController } from "../../controllers/load-controller.js";
import { readOutcome } from "../../controllers/read-controller.js";
import { refusalTpl } from "../../components/load-renders.js";

/** The name of the delay before the column reads the device again. */
const DEVICE_READ = "device-read";

/** The keyed page targets of the view's values. */
type TCacheKeyed = "client-cache-live" | "client-cache-source" | "client-cache-actuality" | "client-cache-idb" | "client-cache-graph";
/** A value's page target, keyed by `key`. */
const cacheId = (local: TCacheKeyed, key: string): TPageConcern => pageConcern(local, key);
/** How soon after a change the device is read again: the stream can change many times a second, the device once in this.
 *  Short enough that what the device caches is reported as it happens, long enough that a burst is one read. */
const DEVICE_READ_DELAY_MS = 150;

const at = (t: number | undefined): string => (t === undefined || !Number.isFinite(t) ? "" : new Date(t).toISOString().slice(11, 23));
/** The feature the actuality feature being read declared, from its first rows a view has read. An actuality feature declares its feature at
 *  its start, so this reads the first rows rather than actuality. */
function featureBeingRead(sources: ActualitySource[]): string {
	for (const source of sources) {
		for (const { from, to } of source.cachedRanges()) {
			for (let i = from; i < Math.min(to, from + FEATURE_WITHIN_ROWS); i++) {
				const row = source.rowAt(i) as { type?: string; featureName?: string } | undefined;
				if (row?.type === EVENT_TYPE.feature && row.featureName) return row.featureName;
			}
		}
	}
	return "";
}

/** How far into an actuality feature its feature declaration is looked for: an actuality feature declares it at its start. */
const FEATURE_WITHIN_ROWS = 20;

/** What a source is doing, one word a reader waits for: refused a record this device holds, not yet read, cut off from actuality,
 *  behind what actuality has announced, or read and current. Each is a fact of the reading, so a state isn't inferred from what happens to arrive. */
const stateOf = (source: ActualitySource): string =>
	source.refused !== null ? "refused" : source.ended ? "ended" : !source.loaded ? "loading" : source.disconnected ? "disconnected" : source.behind ? "behind" : "loaded";
const spans = (ranges: Range[]): string => (ranges.length === 0 ? "none" : ranges.map((r) => `${r.from}..${r.to - 1}`).join(", "));
const cachedRows = (ranges: Range[]): number => ranges.reduce((n, r) => n + (r.to - r.from), 0);

/** A graph the device holds, by its database, with how much of each type it holds. */
type TGraphHeld = { database: string; saturation: TGraphSaturation };
/** What a read of the device returns: the actualities it holds, its databases, the site's registry as it was cached, and its graphs. */
type TDeviceRead = { held: THeldActuality[]; databases: TIdbDatabaseSummary[]; registry: TStoredRegistry | undefined; graphs: TGraphHeld[] };
/** The device before its first read completes. */
const UNREAD_DEVICE: TDeviceRead = { held: [], databases: [], registry: undefined, graphs: [] };

/** What this view reads of the device, as its section titles it and as a read again of the device states it. */
/** What a read of this device's held actualities is named as, in the states and remedies that refer to it. */
export const THE_HELD_ACTUALITIES = "the actualities stored on this device";
/** The cursor's state at the live edge, where it sits on the newest row. */
export const CURSOR_LIVE_EDGE = "live edge";
/** The empty state of a device that holds no actuality. */
export const NO_ACTUALITY_STORED = "No actuality is stored on this device.";
/** The empty state of a view that has read no actuality yet. */
export const NO_VIEW_READ_YET = "No view has read actuality yet.";
/** The empty state of a view that has seen no event since it opened. */
export const NO_EVENT_SINCE_OPENED = "No event has arrived since this view opened.";
/** The note that states the device time a view opened at, which the live counts are measured from. */
export const SINCE_VIEW_OPENED = "Since this view opened";
/** What the list states of an actuality whose database holds no feature record. */
export const NO_FEATURE_RECORD = "no feature record";
/** The prompt a press of delete shows before the deletion is confirmed. */
export const DELETE_CONFIRM = "delete it?";
/** The refusal of a deletion of `actuality` that failed with `detail`, which the device states. */
export const deleteFailedSaid = (actuality: string, detail: string): string => `This device didn't delete actuality ${actuality}: ${detail}`;
/** The name of an actuality, which the notes and controls that act on it name it by. */
export const actualityRef = (actuality: string): string => `actuality ${actuality}`;
/** The name of an actuality and the records of it on this device, which the controls that act on it name it by. */
export const actualityRecordsSaid = (actuality: string): string => `${actualityRef(actuality)} and its records on this device`;
/** The note that states an actuality and the number of its records were deleted. */
export const deletedSaid = (actuality: string, records: number): string => `${actualityRef(actuality)} and its ${records} records are deleted`;

export class ShuClientCacheColumn extends ShuElement<typeof ClientCacheColumnSchema> {
	static override persistFields = ["openSections"];

	/** The instant this view shows, which is the page's time cursor or the moment `data-snapshot-time` states. */
	readonly #timeline = new TimelineViewController(this);
	#unsubscribes = new Map<ActualitySource, () => void>();
	/** What the device holds. A read that starts while one is under way replaces it, so what changed since is read, and the last
	 *  read the view shows is the device's latest. */
	readonly #device = new LoadController<TDeviceRead>(this, () =>
		readOutcome(async () => {
			const [held, databases, registry, graphs] = await Promise.all([actualitiesHeld(), deviceSummary(), pageDeviceStore().registry(), graphSaturations()]);
			return { held, databases, registry, graphs };
		}),
	);
	/** Whether the device has been read: before that, what it caches is pending, not absent. */
	get #deviceRead(): boolean {
		return this.#device.page !== undefined;
	}
	/** The device's read, empty before the first completes. */
	get #read(): TDeviceRead {
		const read = this.#device.page;
		return read === undefined ? UNREAD_DEVICE : read;
	}
	get #held(): THeldActuality[] {
		return this.#read.held;
	}
	get #databases(): TIdbDatabaseSummary[] {
		return this.#read.databases;
	}
	get #registry(): TStoredRegistry | undefined {
		return this.#read.registry;
	}
	get #graphs(): TGraphHeld[] {
		return this.#read.graphs;
	}
	readonly #clock = new ClockController(this);
	#liveByLevel = new Map<string, { count: number; newest?: number }>(); // what the live stream delivered since this view opened
	#openedAt = 0; // the device's time when this view opened: what "since this view opened" is measured from
	#deleted: { actuality: string; records: number } | undefined; // what the last deletion removed
	/** The actuality whose deletion a reader pressed, which waits for the reader to confirm it. */
	#confirming: string | undefined;
	/** Why this device didn't delete the actuality a reader last confirmed. */
	#deleteRefused: TPageRefusal | undefined;

	static styles = [
		shuBaseStyles,
		// A value a reader can act on reads as the value, not as a control: the action is the value itself.
		css`
			:host {
				display: block;
				overflow: auto;
				font-size: var(--shu-font-md);
				padding: var(--shu-space-3);
			}
			.status { display: flex; flex-wrap: wrap; gap: var(--shu-space-2) var(--shu-space-4); margin: 0 0 var(--shu-space-3); font-size: var(--shu-font-sm); }
			table {
				border-collapse: collapse;
				width: 100%;
				font-family: var(--shu-font-family);
				font-size: var(--shu-font-sm);
			}
			th,
			td {
				text-align: left;
				padding: var(--shu-space-1) var(--shu-space-2);
				vertical-align: top;
				white-space: nowrap;
			}
			th {
				color: var(--shu-fg-muted);
				font-weight: 600;
			}
			.empty {
				color: var(--shu-fg-faded);
				padding: var(--shu-space-2);
			}
			.note {
				color: var(--shu-fg-muted);
				font-size: var(--shu-font-sm);
				padding: 0 var(--shu-space-2) var(--shu-space-2);
			}
			button.link {
				font: inherit;
				color: var(--shu-accent);
				background: none;
				border: none;
				padding: 0;
				cursor: pointer;
				text-align: left;
			}
			button.link:hover {
				text-decoration: underline;
			}
			tr.reading {
				background: var(--shu-bg-elevated);
			}
		`,
	];

	constructor() {
		super(ClientCacheColumnSchema, { openSections: [] });
	}

	summarizeForContext(): TLinkedData | null {
		return {
			"@id": "view:client-cache",
			"@type": AS_NOTE,
			name: "what this page caches of actuality",
			cursor: this.#timeline.cursor,
			registry: registryOrigin(),
			sources: actualitySources().map((s) => ({ level: s.level, ...s.extent(), cached: spans(s.cachedRanges()), cursorRow: this.#cursorRowIn(s) })),
			openedAt: this.#openedAt,
			live: Object.fromEntries(this.#liveByLevel),
			actualities: this.#held.map(({ actuality, ran }) => ({ actuality, ...ran })),
			deleted: this.#deleted === undefined ? null : this.#deleted,
			indexedDb: this.#databases,
		};
	}

	protected override onConnected(): void {
		this.#openedAt = Date.now();
		this.#watchSources();
		void this.#readDevice(); // the device at once on open; after changes, at the bounded cadence
		// A source made from now on (a view opened at another level) is watched from the moment it exists.
		this.autoTeardown(subscribeActualitySources(() => this.#changed()));
		// An actuality feature the reader chose, or a new one the server began: both change what every view reads.
		this.autoTeardown(subscribeActualityFeatureSwitch(() => this.#changed()));
		// The sources persist what they read after they report it, so what the device caches is read again when it is written.
		this.autoTeardown(followDeviceWrites(() => this.#changed()));
		// Every live batch: counted by level and shown, whether or not any source takes it (a page without an open event view doesn't take a batch).
		this.autoTeardown(
			subscribeBatchedEvents({
				onBatch: (events) => {
					for (const e of events as Array<Record<string, unknown>>) {
						const { level } = EventLevelSchema.parse(e);
						const seen = this.#liveByLevel.get(level);
						const t = Number(e.timestamp);
						const newest = !Number.isFinite(t) ? seen?.newest : seen?.newest === undefined ? t : Math.max(seen.newest, t);
						this.#liveByLevel.set(level, { count: seen === undefined ? 1 : seen.count + 1, ...(newest === undefined ? {} : { newest }) });
					}
					this.#changed();
				},
			}),
		);
		this.autoTeardown(() => {
			for (const off of this.#unsubscribes.values()) off();
			this.#unsubscribes.clear();
		});
	}

	/** Something moved: what is in memory shows at once; the device is read again soon, once for however many changes. */
	#changed(): void {
		this.#watchSources();
		this.requestUpdate();
		this.#clock.coalesce(DEVICE_READ, DEVICE_READ_DELAY_MS, () => void this.#readDevice());
	}

	/** Every source built so far is watched for its changes (a page landing, the extent growing, a new actuality). */
	#watchSources(): void {
		for (const src of actualitySources()) {
			if (this.#unsubscribes.has(src)) continue;
			this.#unsubscribes.set(
				src,
				src.subscribe(() => this.#changed()),
			);
		}
	}

	/** Reads the device again, keeping what it shows until the read completes. */
	async #readDevice(): Promise<void> {
		await this.#device.refresh();
	}

	/** Delete one actuality this device holds, and report what went. The actuality being read doesn't have a control for it:
	 *  a reader reads another actuality first, so an actuality isn't deleted under a view drawing it. The actualities are
	 *  read again here rather than on the ordinary cadence, so the list a reader sees after the deletion is the list the
	 *  device holds. */
	// U-DECISION: a failed device deletion offers a read again of the device, since a deletion that stopped part way leaves what the
	// device holds unknown until it is read: no site call names that read, so the remedy names it in words and the view notes its own
	// device read as the one that performs it.
	async #delete(held: THeldActuality): Promise<void> {
		this.#confirming = undefined;
		this.#deleteRefused = undefined;
		const deleting = await deleteActuality(held).then(
			(records) => ({ records }),
			(error: unknown) => ({ error: deleteFailedSaid(held.actuality, errorDetail(error)) }),
		);
		if ("error" in deleting) {
			this.#deleteRefused = { error: deleting.error, remedy: readPageAgain(THE_HELD_ACTUALITIES, () => void this.#readDevice()) };
			return this.requestUpdate();
		}
		// The read after the deletion replaces a read begun before it, which still lists the actuality.
		await this.#device.refresh();
		this.#deleted = { actuality: held.actuality, records: deleting.records };
		this.requestUpdate();
	}

	/** Holds the deletion of `actuality` until a reader confirms it, or, as `actuality` is undefined, cancels the one held. */
	#confirm(actuality: string | undefined): void {
		this.#confirming = actuality;
		this.requestUpdate();
	}

	/** The delete control of a held actuality other than the one being read, or the confirmation of its deletion where a reader pressed it. */
	#deleteControl(held: THeldActuality, id: (field: string) => TPageConcern): TemplateResult {
		const what = actualityRecordsSaid(held.actuality);
		const [remove, confirming] = [id("delete"), id("confirming")];
		if (this.#confirming !== held.actuality)
			return html`<button class="link" data-concern=${remove.concern} data-concern-key=${remove.key ?? nothing} title=${`delete ${what}`} @click=${() => this.#confirm(held.actuality)}>delete</button>`;
		return html`<span data-concern=${confirming.concern} data-concern-key=${confirming.key ?? nothing}
			>${DELETE_CONFIRM} <button class="link" data-concern=${SHU_CONCERNS["client-cache-delete-confirm"]} ${labelledAs(`delete ${what}`)} @click=${() => void this.#delete(held)}>delete</button>
			<button class="link" data-concern=${SHU_CONCERNS["client-cache-delete-cancel"]} ${labelledAs(`keep ${what}`)} @click=${() => this.#confirm(undefined)}>keep</button></span
		>`;
	}

	/** The cursor's row in a source, among the rows it caches: -1 where the cursor isn't on a cached row (the live edge, or before the first cached). */
	#cursorRowIn(src: ActualitySource): number {
		const cursor = this.#timeline.cursor;
		if (cursor === null) return -1;
		const rows: Array<{ index: number; timestamp: number }> = [];
		for (const { from, to } of src.cachedRanges())
			for (let i = from; i < to; i++) {
				const event = src.rowAt(i);
				if (event) rows.push({ index: i, timestamp: renderedAt(event) });
			}
		return rowAtCursor(timedRows(rows), cursor);
	}

	/** Put the shared cursor at an instant this view reports, so every open view scrubs to the moment a reader clicked. */
	#cursorTo(instant: number | undefined): void {
		if (instant === undefined || !Number.isFinite(instant)) return;
		this.#timeline.movePage(atLiveEdge(instant) ? null : instant);
	}

	/** An instant a reader can act on: clicking it moves the shared cursor there. */
	#instant(id: TPageConcern, value: number | undefined): TemplateResult {
		const shown = at(value);
		return shown === ""
			? html`<td data-concern=${id.concern} data-concern-key=${id.key ?? nothing}></td>`
			: html`<td data-concern=${id.concern} data-concern-key=${id.key ?? nothing}><button class="link" title="scrub every view to this moment" @click=${() => this.#cursorTo(value)}>${shown}</button></td>`;
	}

	/** The spans a source caches, each one a control: clicking a span scrubs to the first row it caches. */
	#spans(source: ActualitySource, id: TPageConcern): TemplateResult {
		const ranges = source.cachedRanges();
		if (ranges.length === 0) return html`<td data-concern=${id.concern} data-concern-key=${id.key ?? nothing}>none</td>`;
		// The cell holds the spans' text alone, so a read of its text reads `0..41, 60..99` and not the template's whitespace.
		return html`<td data-concern=${id.concern} data-concern-key=${id.key ?? nothing}>${ranges.map(
			(r, i) =>
				html`${i > 0 ? ", " : ""}<button class="link" title="scrub to the first row this span caches" @click=${() => this.#cursorTo(Number(source.rowAt(r.from)?.timestamp) || undefined)}>${r.from}..${r.to - 1}</button>`,
		)}</td>`;
	}

	#section(section: TClientCacheSection, name: string, content: TemplateResult, count?: number): TemplateResult {
		return disclosure(name, content, this.state.openSections.includes(section), {
			count,
			concern: pageConcern("client-cache-section", section),
			onToggle: (open) => this.setState({ openSections: listWith(this.state.openSections, section, open) }),
		});
	}

	render(): TemplateResult {
		const sources = actualitySources();
		const cursor = this.#timeline.cursor;
		// The moment every source reads around, which is the cursor once a reader has moved it: what is read is what a
		// reader is looking at, and this shows it rather than leaving it to be inferred from the rows.
		const readingMoment = actualityReadingAt();
		// The actuality being read: the one of the actuality feature a reader chose, else the newest this device holds, which is the
		// one being recorded while a site is recording one.
		const chosen = currentActualityFeature();
		const readable = this.#held.flatMap((held) => (held.ran === undefined ? [] : [{ held, newest: held.ran.newest }]));
		const reading = chosen === undefined ? readable[0]?.held.actuality : actualityOf(chosen);
		const earlier = readable.find(({ held }) => held.actuality !== reading);
		const registry = registryOrigin();
		const respondedAt = serverLastRespondedAt();
		const cached = this.#registry;
		// What the actuality being read ran, from the device's list, else from the rows read: a page names what it is reading
		// as soon as it has read it.
		const named = (actuality: string | undefined): string => {
			const ran = this.#held.find((a) => a.actuality === actuality)?.ran;
			if (ran !== undefined) return ran.features.join(", ");
			const declared = featureBeingRead(sources);
			if (declared !== "") return declared;
			return actuality === undefined ? "" : actuality;
		};
		const cell = (id: TPageConcern, value: unknown): TemplateResult => html`<td data-concern=${id.concern} data-concern-key=${id.key ?? nothing}>${value}</td>`;
		return html`<div data-concern=${SHU_CONCERNS["client-cache-view"]}>
			<p class="status" data-concern=${SHU_CONCERNS["client-cache-status"]}>
				<span>Server ${respondedAt === undefined ? "has not responded" : `last responded at ${at(respondedAt)}`}</span>
				<span>${this.#deviceRead ? `${this.#held.length} actualities held` : "Reading device"}</span>
				${this.#device.render<TemplateResult | typeof nothing>({ pending: () => nothing, running: () => nothing, completed: () => nothing, failed: (refusal) => refusalTpl(refusal) })}
				<span>Cursor ${cursor === null ? CURSOR_LIVE_EDGE : at(cursor)}</span>
			</p>
			${this.#section(
				CLIENT_CACHE_SECTION.registry,
				"Registry",
				html`<div data-concern=${SHU_CONCERNS["client-cache-registry"]}>${
					registry === undefined
						? "pending"
						: registry.from === "site"
							? `from the server${cached ? `, cached on the device at ${at(cached.savedAt)}` : ""}`
							: `from the device, cached at ${at(registry.savedAt)} (the server did not respond)`
				}</div>`,
			)}
			${this.#section(
				CLIENT_CACHE_SECTION.server,
				"Server",
				html`<div data-concern=${SHU_CONCERNS["client-cache-server"]}>${respondedAt === undefined ? "has not responded to this page" : `last responded at ${at(respondedAt)}`}</div>`,
			)}
			${this.#section(
				CLIENT_CACHE_SECTION.cursor,
				"Cursor",
				html`<div data-concern=${SHU_CONCERNS["client-cache-cursor"]}>
				${cursor === null ? CURSOR_LIVE_EDGE : html`${at(cursor)} <button class="link" title="back to the live edge" @click=${() => this.#timeline.movePage(null)}>to the live edge</button>`}
			</div>
			<div data-concern=${SHU_CONCERNS["client-cache-reading-at"]}>${readingMoment === undefined ? "following the newest records" : `actuality is read around ${at(readingMoment)}`}</div>`,
			)}
			${this.#section(
				CLIENT_CACHE_SECTION.live,
				"Live stream",
				html`<p class="note">${SINCE_VIEW_OPENED} (device time ${at(this.#openedAt)})</p>
			${
				this.#liveByLevel.size === 0
					? emptyState({ message: NO_EVENT_SINCE_OPENED, next: actualityStepsNext() })
					: html`<table>
							<tr>
								<th>level</th>
								<th>events</th>
								<th>newest</th>
							</tr>
							${HAIBUN_LOG_LEVELS.filter((l) => this.#liveByLevel.has(l)).map((l) => {
								const seen = this.#liveByLevel.get(l) as { count: number; newest?: number };
								return html`<tr>
								<td>${l}</td>
								${cell(cacheId("client-cache-live", l), seen.count)}${this.#instant(cacheId("client-cache-live", `${l}-newest`), seen.newest)}
							</tr>`;
							})}
						</table>`
			}`,
				[...this.#liveByLevel.values()].reduce((total, seen) => total + seen.count, 0),
			)}
			${this.#section(
				CLIENT_CACHE_SECTION.sources,
				"Actuality sources",
				html`
			${
				sources.length === 0
					? emptyState({ message: NO_VIEW_READ_YET, next: actualityStepsNext() })
					: html`<table>
							<tr>
								<th>level</th>
								<th>events</th>
								<th>first</th>
								<th>newest</th>
								<th>page</th>
								<th>cached</th>
								<th>cached rows</th>
								<th>cursor row</th>
								<th>state</th>
							</tr>
							${sources.map((s) => {
								const e = s.extent();
								const cached = s.cachedRanges();
								const row = this.#cursorRowIn(s);
								const id = (field: string): TPageConcern => cacheId("client-cache-source", `${s.level}-${field}`);
								return html`<tr>
								<td>${s.level}</td>
								${cell(id("events"), e.total)}${this.#instant(id("first"), e.first)}${this.#instant(id("newest"), e.last)}${cell(id("page"), s.pageSize)}
								${this.#spans(s, id("cached"))}${cell(id("cached-rows"), cachedRows(cached))}${cell(id("cursor"), row < 0 ? "" : row)}${cell(id(stateOf(s)), s.refused === null ? stateOf(s) : html`<shu-refusal .refusal=${s.refused}></shu-refusal>`)}
							</tr>`;
							})}
						</table>`
			}`,
				sources.length,
			)}
			${this.#section(
				CLIENT_CACHE_SECTION.held,
				"Actualities held",
				html`<p class="note">Found in the ${FEATURES_READ} newest feature records of each database, and listed with their features. A database without a feature record is listed by the actuality it is named by.</p>
			<div>
				reading
				<span data-concern=${SHU_CONCERNS["client-cache-reading"]}>${named(reading) === "" ? "not reading an actuality yet" : named(reading)}</span>
				${earlier === undefined ? "" : html` <button data-concern=${SHU_CONCERNS["client-cache-read-earlier"]} @click=${() => readHeldActuality(earlier.held, earlier.newest)}>read the one before it</button>`}
			</div>
			${
				this.#held.length === 0
					? emptyOrLoading(this.#deviceRead, THE_HELD_ACTUALITIES, { message: NO_ACTUALITY_STORED, next: actualityStepsNext() })
					: html`<table data-concern=${SHU_CONCERNS["client-cache-held"]}>
							<tr>
								<th>actuality</th>
								<th>features</th>
								<th>reading</th>
								<th>began</th>
								<th>newest</th>
								<th>delete</th>
							</tr>
							${this.#held.map((a) => {
								const id = (field: string): TPageConcern => cacheId("client-cache-actuality", `${a.actuality}-${field}`);
								const [row, read] = [cacheId("client-cache-actuality", a.actuality), id("read")];
								const { ran } = a;
								return html`<tr data-concern=${row.concern} data-concern-key=${row.key ?? nothing} class=${a.actuality === reading ? "reading" : ""}>
								<td>
									${a.actuality === reading || ran === undefined ? a.actuality : html`<button class="link" data-concern=${read.concern} data-concern-key=${read.key ?? nothing} title="read this actuality" @click=${() => readHeldActuality(a, ran.newest)}>${a.actuality}</button>`}
								</td>
								${cell(id("features"), ran === undefined ? NO_FEATURE_RECORD : ran.features.join(", "))}${cell(id("reading"), a.actuality === reading ? "reading" : "")}
								${this.#instant(id("began"), ran?.first)}${this.#instant(id("newest"), ran?.last)}
								<td>
									${a.actuality === reading ? "" : this.#deleteControl(a, id)}
								</td>
							</tr>`;
							})}
						</table>`
			}
			${this.#deleted === undefined ? "" : html`<div data-concern=${SHU_CONCERNS["client-cache-deleted"]}>${deletedSaid(this.#deleted.actuality, this.#deleted.records)}</div>`}
			${this.#deleteRefused === undefined ? "" : html`<shu-refusal data-concern=${SHU_CONCERNS["client-cache-delete-refused"]} .refusal=${this.#deleteRefused}></shu-refusal>`}
			`,
				this.#deviceRead ? this.#held.length : undefined,
			)}
			${this.#section(
				CLIENT_CACHE_SECTION.indexedDb,
				"IndexedDB",
				html`<p class="note">This build reads the cache format ${CACHE_SHAPE}. A cache written in another format is cleared when its database opens.</p>
			${
				this.#databases.length === 0
					? emptyOrLoading(this.#deviceRead, "this origin's IndexedDB databases", { message: "This origin has no IndexedDB database.", next: actualityStepsNext() })
					: html`<table>
							<tr>
								<th>database</th>
								<th>version</th>
								<th>store</th>
								<th>records</th>
							</tr>
							${this.#databases.flatMap((d) =>
								d.stores.map(
									(s) =>
										html`<tr>
										<td>${d.name}</td>
										<td>${d.version}</td>
										<td>${s.name}</td>
										${cell(cacheId("client-cache-idb", `${d.name}-${s.name}`), s.count)}
									</tr>`,
								),
							)}
						</table>`
			}`,
				this.#deviceRead ? this.#databases.length : undefined,
			)}
			${this.#section(
				CLIENT_CACHE_SECTION.graph,
				"Graph",
				html`<p class="note">Each database stores its graph up to a bound, and deletes its oldest quads once the bound is passed.</p>
			${
				this.#graphs.length === 0
					? emptyOrLoading(this.#deviceRead, "the graph stored on this device", { message: "No graph is stored on this device.", next: actualityStepsNext() })
					: html`<table>
							<tr>
								<th>database</th>
								<th>quads</th>
								<th>bound</th>
								<th>dropped</th>
							</tr>
							${this.#graphs.map(
								({ database, saturation }) =>
									html`<tr>
									<td>${database}</td>
									${cell(cacheId("client-cache-graph", `${database}-held`), saturation.held)}${cell(cacheId("client-cache-graph", `${database}-bound`), saturation.bound)}${cell(cacheId("client-cache-graph", `${database}-dropped`), saturation.dropped)}
								</tr>`,
							)}
						</table>`
			}`,
				this.#deviceRead ? this.#graphs.length : undefined,
			)}
		</div>`;
	}
}

defineElement(SHU_TAG.CLIENT_CACHE_COLUMN, ShuClientCacheColumn);
