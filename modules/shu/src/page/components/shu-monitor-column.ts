/**
 * <shu-monitor-column>: actuality's live log in a miller column.
 * A ShuEventConsumer: the base owns the shared event log (one backfill + live merge + dedup); this view only derives
 * its rows from it. Clickable time values dispatch TIME_SYNC for cross-view synchronization.
 */
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, css, unsafeCSS, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import * as z from "zod";
import { shuBaseStyles, SHU_METADATA_CSS, SHU_VIEWPORT_CSS } from "./styles.js";
import { SHOW_CONTROLS_FIELD, ShuElement, type TLinkedData } from "./shu-element.js";
import { eventMarkerStyle, markFor } from "../derivations/event-marker.js";
import type { TEventMarkerStyle } from "../derivations/status-mark.js";
import type { TSymbol } from "@haibun/core/lib/domains/symbols.js";
import { HAIBUN_LOG_LEVELS, RECORDED_STATUS, EVENT_KIND } from "@haibun/core/lib/domains/protocol.js";
import "./shu-virtual-column.js";
import { STAGES_FIGURE_CSS, stagesFigureTpl } from "./stages-figure.js";
import { STAGE_STATUS } from "../domains/stage.js";
import { virtualColumnCss } from "./shu-virtual-column.js";
import { atLiveEdge, ActualityController, type ActualitySource, type TEventRecord } from "../client-cache/controllers/actuality-controller.js";
import { SCROLL_TO_INDEX, type TSeekBy, type TSeekEdge } from "./shu-scrollbar.js";
import { SHU_EVENT, SHU_TAG, TIME_SYNC_CLASS } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import type { WindowedSource } from "../derivations/windowed-source.js";
import { artifactAt, artifactUrl } from "../controllers/artifact-controller.js";
import { readAgainControl, unavailableOrEmpty } from "./empty-state.js";
import { actualityUnavailable } from "./actuality-states.js";
import { actionRef, originLink, stepPathTpl, recordRef } from "./shu-ref.js";
import { externalLinkTpl } from "./ref-navigation.js";
import { StepLineSchema, type TStepLine } from "@haibun/core/lib/seq-path.js";
import { stepPathOfEvent } from "../derivations/steps.js";
import { artifactOf } from "@haibun/core/lib/domains/run-artifact.js";
import { principalAddress, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import type { TGraphShown } from "../derivations/graph-shown.js";
import { graphOfTypes } from "../controllers/catalog-controller.js";
import { VIEW } from "../graph/domains/views.js";
import { cursorMark, rowAtCursor, timedRows, type TScrollMarker, type TTimedRows } from "../derivations/rail.js";
import { TimelineViewController } from "../controllers/timeline-view-controller.js";
import { requestPaneFrom } from "../controllers/pane-controller.js";
import { addsToSelection, type DesiredPane } from "../derivations/pane-kinds.js";
import { AS_ORDERED_COLLECTION } from "@haibun/core/lib/domains/vocabularies.js";
import { optionTpl } from "./option.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** The source the monitor reports an artifact it couldn't show under. */
const MONITOR_SOURCE = "shu-monitor-column";

const MonitorColumnSchema = z.object({
	level: z.enum(HAIBUN_LOG_LEVELS),
	tail: z.boolean(),
	/** Whether the steps run to carry other steps out are shown. They report under the steps a reader wrote, so a
	 *  reader reading what a feature did is not shown them, and a reader asking how it was done is. */
	substeps: z.boolean(),
	showControls: z.boolean(),
});

/**
 * What pressing a row opens: the record that row is.
 *
 * Every row of the log is a record of actuality: a step, something actuality logged, or something it produced. A step has a
 * view of its own; every other record is opened the way any record of the graph is. Opened only where a row carried a
 * step, a reader learned that some rows respond to a press and others don't, and the row didn't show
 * which: what a run logged over a connection is as much a record as the step it was logged during.
 *
 * A row that doesn't name a record doesn't open a view: it is a row of something actuality never wrote down.
 */
export function opens(row: TLogRow): DesiredPane | undefined {
	return row.record ? { paneType: "entity", persistedAs: row.record.persistedAs, id: row.record.id } : undefined;
}

/** The monitor's window of a reading: the rows, the rail's marks over them, and the rows the time cursor reads. */
type TMonitorWindow = { rows: TLogRow[]; marks: TScrollMarker[]; timed: TTimedRows };

export type TLogRow = {
	/** How a step went, or how a lifecycle row reports it. */
	status?: string;
	/** A step's line: how long it took, where it ran, and what it had to hold to run, as its record states them. */
	line?: TStepLine;
	time: string;
	timestamp: number;
	level: string;
	step: string;
	message: string;
	/** The one symbol the row carries: how the step went, or the level at which a message reports. */
	symbol: TSymbol;
	/** The path of the step the row is of, or was logged or produced during. */
	path?: number[];
	/** The record this row is: pressing a row opens it, and a row that is not a step is opened the way any record of
	 *  the graph is. */
	record?: { persistedAs: string; id: string };
	/** What this step produced, as the images a reader sees beside its words: a screenshot taken after a step is part of
	 *  the step a reader was reading, so the row of that step shows it. */
	produced?: Array<{ url: string; what: string }>;
	/** On a substep, the step it was run to carry out: the step that established it, which a reader reads from its row. */
	partOf?: number[];
	/** How this row marks the rail, for the rows to mark. Determined from the event when the row is built, by the
	 *  same two calls the timeline marks its track with, so the rail and the timeline never disagree about which
	 *  events matter or what they look like. */
	mark?: TEventMarkerStyle;
};

/** Whether the row of the step that produced this carries it, which is where a reader is shown it. Such a row is read
 *  by actuality's document, which places it by its own reading, and doesn't take room here. */
const carried = (e: Record<string, unknown> | undefined): boolean => e?.carriedBy !== undefined;

/** What a produced thing is called: what kind it is and where it is, as actuality recorded it. */
function producedName(e: Record<string, unknown>): string {
	const { kind, path } = artifactOf(e);
	return path === undefined ? kind : `${kind} ${path}`;
}

const LEVEL_ORDER: readonly string[] = HAIBUN_LOG_LEVELS;

// Tail retention while following the live edge: the shared log caches only events within this span of the newest one, so a
// long-running tab stays bounded instead of holding the whole history. It slides with the edge in quarter-span steps so
// eviction happens in chunks, not per event. Generous enough that following and a little scroll-back stay inside it; a
// reader who scrolls further (follow pauses) gets the full history back until they return to the edge. Tunable.

/**
 * The marks a filtered log puts on its rail: every row whose event has one, at its place in that log.
 *
 * The rail carries what the timeline carries: the same events, in the same colours and glyphs, since both take their
 * mark from `markFor`. This determines only WHERE each mark is placed, which on a log is the row's index rather than a
 * moment in time. Indices are into the list passed in, so they address the rows to which the reader can scroll.
 * Pure, so which rows mark the rail is tested without a virtualizer.
 */
export function railMarkers(rows: readonly TLogRow[], indices?: readonly number[]): TScrollMarker[] {
	const markers: TScrollMarker[] = [];
	rows.forEach((row, i) => {
		// A mark is placed at the row's index in ACTUALITY (`indices`, when the rows are the cached part of a longer list), so it
		// is placed on the rail where actuality has it, not where the cached list does. Both halves of what the row reports:
		// what it is about and what happened to it. Either alone leaves marks a reader cannot tell apart: every feature
		// boundary reads "▸ feature" without the first, and a log line doesn't name a step without the second.
		const index = indices?.[i] ?? i;
		if (row.mark) markers.push({ ...row.mark, index, id: `${row.step}-${index}`, label: [row.step, row.message].filter(Boolean).join(" ") });
	});
	return markers;
}

/** What the monitor reads, which its wait states. */
const ACTUALITY_EVENTS = "actuality's events";

export class ShuMonitorColumn extends ShuElement<typeof MonitorColumnSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** The instant this view shows, which is the page's time cursor or the moment `data-snapshot-time` states. */
	readonly #timeline = new TimelineViewController(this);
	/** Collapsed, the strip doesn't have room for the log's rows, but it has room for the scroll rail: the rail is already a narrow vertical
	 *  strip carrying a mark per significant event and driving the log's position, so the strip IS the rail, left where
	 *  it is. The view doesn't copy the rail into a second control, so a copy doesn't need to be kept in step. */
	static override rendersOwnSpine = true;

	/** Set by the pane while this column is serving as its own strip. A plain reactive property, so the attribute the
	 *  pane writes re-renders this column the way any other attribute-bound property does. */
	@property({ type: Boolean }) accessor spine = false;

	/** Actuality's live log as an ordered collection of rows (time, level, step, message). */
	summarizeForContext(): TLinkedData | null {
		if (this.rows.length === 0) return null;
		return {
			"@id": "view:monitor",
			"@type": AS_ORDERED_COLLECTION,
			name: "actuality's live log",
			totalItems: this.rows.length,
			items: this.rows.map((r) => ({ time: r.time, level: r.level, step: r.step, message: r.message })),
		};
	}

	/** The graph on the steps of the log, left to right, each after the one it follows. */
	override graphShown(): TGraphShown | undefined {
		const steps = graphOfTypes([SEQ_PATH_LABEL]);
		return steps === undefined ? undefined : { types: [SEQ_PATH_LABEL], layout: VIEW.lr };
	}

	// The log this view reads is actuality at its level: a window of the records actuality wrote, which the rail spans by
	// index. Rows are derived from those records as they are painted. One source per level, shared across views,
	// swapped when the level changes.
	/** The reading this view reads, made when it connects: a view constructed and never connected would otherwise
	 *  leave a reading of the actuality that a view doesn't read. The window derives from it once per change of it. */
	#runs = new ActualityController<TMonitorWindow>(this, (run) => this.#windowOf(run));
	#rowCache = new WeakMap<object, TLogRow>();
	#source: WindowedSource<TLogRow> = this.#rowsOver(() => this.#run);
	#currentIdx = -1;
	#cursorMark = -1;
	#marks: TScrollMarker[] = []; // the rail's marks, derived when the window changes rather than when the rail draws

	get #run(): ActualitySource {
		return this.#runs.source;
	}
	static styles = [
		virtualColumnCss,
		shuBaseStyles,
		// The first column holds its own content: a long step path is shortened to the column's width rather than pushing the
		// duration out of the column and over the words beside it.
		// What a step produced, at the height of its own row: a reader reading actuality's steps sees what each one made, and
		// follows the image itself to see it whole.
		css`
		:host { ${unsafeCSS(SHU_VIEWPORT_CSS)} font-family: var(--shu-font-reading); font-size: var(--shu-font-md); }
		:host(:not([data-show-controls])) .toolbar { display: none; }
		.toolbar { display: flex; gap: var(--shu-space-3); align-items: center; padding: var(--shu-space-2) var(--shu-space-4); flex: 0 0 auto;
			background: var(--shu-bg-soft); border-bottom: var(--shu-border-w) solid var(--shu-border); }
		.toolbar select { font-size: var(--shu-font-sm); padding: var(--shu-space-1) var(--shu-space-2); }
		.toolbar .count { margin-left: auto; ${unsafeCSS(SHU_METADATA_CSS)} }
		.log-rows { flex: 1; overflow: auto; }
		.log-row { display: grid; grid-template-columns: calc(10 * var(--shu-font-md)) 1fr; border-bottom: var(--shu-border-w) solid var(--shu-border); font-size: var(--shu-font-sm); line-height: 1.4; }
		.log-row:hover { background: var(--shu-bg-hover); }
		.log-row .time-group { display: flex; gap: var(--shu-space-2); border-right: var(--shu-border-w) solid var(--shu-border); overflow: hidden; }
		.log-row .time-group:hover { color: var(--shu-accent); }
		.log-row .time-group, .log-row .row-content { padding: var(--shu-space-1) var(--shu-space-2); min-height: var(--shu-control-target); cursor: pointer; }
		.log-row .row-content { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
		.log-row .time { color: var(--shu-fg-muted); margin-left: auto; flex: 0 0 auto; }
		.log-row .time-group:hover .time { color: var(--shu-accent); }
		.log-row .seqpath { color: var(--shu-fg-muted); font-size: var(--shu-font-xs); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
		.carried { display: none; }
		.log-row .produced { display: inline-flex; gap: var(--shu-space-1); vertical-align: middle; margin-left: var(--shu-space-2); }
		.log-row .produced img { height: var(--shu-font-lg); width: auto; border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); display: block; }
		.log-row .dispatch, .log-row .capability { color: var(--shu-fg-muted); font-size: var(--shu-font-xs); margin-left: var(--shu-space-2); }
		.log-row .time, .log-row .seqpath, .log-row .dispatch, .log-row .capability { font-family: var(--shu-font-family); }
		${unsafeCSS(STAGES_FIGURE_CSS)}
		.log-row .step { color: var(--shu-fg); font-weight: 500; }
		.log-row .msg { color: var(--shu-fg-muted); }
		.log-row.error { background: var(--shu-bg-error-soft); }
		.log-row.warn { background: var(--shu-bg-warn-soft); }
	`,
	];

	@property({ attribute: false }) accessor rows: TLogRow[] = [];

	/** The reader's own choice of what to show, kept across reloads. */
	static persistFields = ["level", "substeps", "showControls"] as const;

	constructor() {
		super(MonitorColumnSchema, { level: "info", tail: true, substeps: false, showControls: false });
	}

	protected override onConnected(): void {
		this.#readRun();
		// A press or drag on the rail is the reader saying WHEN, not just where: the row it lands on carries a time, so
		// the cursor every other view reads moves with it. Wheeling does not, over the rail or over the rows: that is
		// reading, and a reader scrolling their own log should not drag every other view along. The rail reports which.
		this.autoListen(this, SCROLL_TO_INDEX, this.#onRailSeek as EventListener);
		// Sent from anywhere on the page: the actions bar holds the playback control, not this column.
		this.autoListen(document, SHU_EVENT.GO_LIVE, this.#onGoLive);
	}

	#onGoLive = (): void => {
		(this.shadowRoot?.querySelector("shu-virtual-column") as { goLive?: () => void } | null)?.goLive?.();
	};

	#onRailSeek = (e: Event): void => {
		const { index, by, edge } = (e as CustomEvent<{ index: number; by: TSeekBy; edge?: TSeekEdge }>).detail;
		if (by !== "press") return; // a wheel over the rail is reading, the same as wheeling the rows
		// The rail's foot is actuality's live end, past the rows the column holds yet, so the cursor leaves any moment and
		// the column tails again.
		if (edge === "end") return this.#timeline.movePage(null), this.#onGoLive();
		const event = typeof index === "number" ? this.#run.rowAt(index) : undefined;
		if (event) this.#cursorTo(event.timestamp); // a cached row is a moment; a page not yet landed lands first
	};

	/** Read actuality as it is now shown: one source per reading, shared across views, swapped when the reader changes
	 *  the level or asks for the steps run to carry other steps out. */
	#readRun(): void {
		const run = this.#runs.read(this.state.level, this.state.substeps);
		this.#source = this.#rowsOver(() => run);
	}

	/** A WindowedSource of rows over actuality source: actuality's extent, each record it holds as a row (derived once per
	 *  record and held), the rest undefined until the window reaches them. The rail marks come from those rows. */
	#rowsOver(run: () => ActualitySource): WindowedSource<TLogRow> {
		return {
			count: () => run().count(),
			rowAt: (i) => {
				const e = run().rowAt(i);
				return e ? this.#rowOf(e) : undefined;
			},
			ensureRange: (a, b) => run().ensureRange(a, b),
			subscribe: (cb) => run().subscribe(cb),
			markers: () => this.#marks,
			// A shot drawn on the row of the step that took it is not a row of its own here, so it doesn't take room.
			rowSize: (i) => (carried(run().rowAt(i)) ? 0 : undefined),
		};
	}

	/** The row for one event, derived once: its time relative to actuality's start, level, step, message and mark. */
	#rowOf(e: TEventRecord): TLogRow {
		const cached = this.#rowCache.get(e);
		if (cached) return cached;
		const ts = e.timestamp;
		const first = this.#run.extent().first ?? ts;
		const { level } = e;
		// The step's own words. What was logged during a step, or produced by one, doesn't have its own words: the path beside it indicates the
		// step that contains it, and a raw id in its place isn't readable to a reader.
		const step = String(e.in ?? "");
		// What a row shows beside the step it names: what was logged, what was produced, or how the step it names turned out.
		const said = e.kind === "artifact" ? producedName(e) : String(e.called || e.type || "");
		const message = e.kind === EVENT_KIND.log ? String((e as { message?: string }).message || "") : said;
		// One glyph per row, and the one that indicates something: how a step went, and the level at which a message reports. Every
		// step of a run reports at the same level, so a level glyph on a step row doesn't separate the rows.
		const { symbol } = eventMarkerStyle(e);
		const path = stepPathOfEvent(e);
		// What the step produced, as images a reader can see: a produced thing that is not an image is named by actuality's
		// own document rather than drawn here.
		const made = Array.isArray(e.produced) ? (e.produced as Array<Record<string, unknown>>) : [];
		const produced = made
			.filter((one) => artifactOf(one).kind === "image")
			.map((one) => ({ url: artifactUrl(one) ?? "", what: producedName(one) }))
			.filter((one) => one.url !== "");
		const partOf = Array.isArray(e.partOf) ? (e.partOf as number[]) : undefined;
		const row: TLogRow = {
			time: `${((ts - first) / 1000).toFixed(1)}s`,
			timestamp: ts,
			level,
			step,
			message,
			symbol,
			...(path === undefined ? {} : { path }),
			...(e.record === undefined ? {} : { record: e.record as { persistedAs: string; id: string } }),
			mark: markFor(e),
			...(produced.length ? { produced } : {}),
			...(partOf === undefined ? {} : { partOf }),
			...(typeof e.status === "string" ? { status: e.status } : {}),
			...(e.line === undefined ? {} : { line: StepLineSchema.parse(e.line) }),
		};
		this.#rowCache.set(e, row);
		return row;
	}

	/** The window of a reading: its cached rows in index order, the rail's marks over them, and the rows the time cursor
	 *  reads. Walked from the spans the source caches, never a scan of actuality's extent. */
	#windowOf(run: ActualitySource): TMonitorWindow {
		const cached: Array<{ index: number; row: TLogRow }> = [];
		for (const { from, to } of run.cachedRanges())
			for (let i = from; i < to; i++) {
				const e = run.rowAt(i);
				// A shot the step's own row carries is read there, so it marks the rail there rather than twice.
				if (e && !carried(e)) cached.push({ index: i, row: this.#rowOf(e) });
			}
		const rows = cached.map(({ row }) => row);
		const indices = cached.map(({ index }) => index);
		return { rows, marks: railMarkers(rows, indices), timed: timedRows(cached.map(({ index, row }) => ({ index, timestamp: row.timestamp }))) };
	}

	private onSubstepsChange = (e: Event): void => {
		this.setState({ substeps: (e.target as HTMLInputElement).checked });
		this.#readRun(); // another reading of actuality: what it holds of the steps run to carry other steps out
	};

	private onLevelChange = (e: Event): void => {
		this.setState({ level: (e.target as HTMLSelectElement).value as z.infer<typeof MonitorColumnSchema>["level"] });
		this.#readRun(); // another level is another source: actuality at that level
	};

	/** Place the shared cursor at a row's instant; the newest row is the live edge, so the cursor there is null (every view follows again). */
	#cursorTo(instant: number): void {
		this.#timeline.movePage(atLiveEdge(instant) ? null : instant);
	}

	private onTimeClick =
		(ts: number) =>
		(e: Event): void => {
			e.stopPropagation();
			this.#cursorTo(ts);
		};

	private onRowClick =
		(row: TLogRow) =>
		(e: Event): void => {
			const opening = opens(row);
			if (!opening) return;
			requestPaneFrom(this, opening, addsToSelection(e as MouseEvent));
		};

	// Derive the window before each render: the rows it holds, the rail markers (every record
	// the shared vocabulary calls significant, so a failure, an artifact or a feature boundary is visible on the rail
	// across the whole log), and the time-cursor row. shu-virtual-column reads the source and virtualizes; its
	// notify-driven follow tails the live edge.
	protected willUpdate(): void {
		// The window derives from the reading once per change of it: a render for any other reason, a move of the time
		// cursor among them, reads the window held, and finds the cursor's row by a binary search of its rows' times.
		const { rows, marks, timed } = this.#runs.derived;
		this.rows = rows;
		this.#marks = marks;
		const cursor = this.#timeline.cursor;
		this.#currentIdx = rowAtCursor(timed, cursor);
		this.#cursorMark = cursorMark(this.#currentIdx, this.#run.count(), cursor);
	}

	render(): TemplateResult {
		const { level } = this.state;
		const total = this.#source.count();
		// In the strip there is room for the rail alone: the strip doesn't show the toolbar or the rows. It is the SAME virtual column in
		// both, in the same place in this template, so the element survives collapsing rather than being torn down and
		// built again, and with it the window it is showing, which is where the reader was.
		const spine = this.spine;
		return html`
			${
				spine
					? nothing
					: html`<div class="toolbar" data-concern=${SHU_CONCERNS["monitor-log-stream"]}>
				<label>level <select data-action="level" @change=${this.onLevelChange}>${LEVEL_ORDER.map((offered) => optionTpl(offered, level))}</select></label>
				<label><input type="checkbox" data-concern=${SHU_CONCERNS["monitor-substeps"]} .checked=${this.state.substeps} @change=${this.onSubstepsChange} /> substeps</label>
				<span class="count">${total} rows</span>
			</div>`
			}
			${
				total === 0 && !spine
					? html`<div class="log-rows">${unavailableOrEmpty(this.#run.loaded, ACTUALITY_EVENTS, actualityUnavailable(this.#run), { message: "Actuality has no event at this log level.", next: readAgainControl(() => void this.#run.readAt()) })}</div>`
					: html`<shu-virtual-column ?spine=${spine} .cursor=${this.#cursorMark} .source=${this.#source} .renderRow=${this.renderLogRow} ?follow=${this.state.tail}></shu-virtual-column>`
			}
		`;
	}

	/** One log row at its absolute index. The time-cursor and future classes read the derived state; `row` is always
	 *  cached (the source caches the whole filtered list), so the skeleton is only a defensive fallback. An arrow so its
	 *  identity is stable across renders, as lit-virtualizer requires. */
	private renderLogRow = (index: number, row: unknown): TemplateResult => {
		const r = row as TLogRow | undefined;
		if (!r) return html`<div class="log-row" data-concern=${SHU_CONCERNS["monitor-log-row"]}></div>`; // its page has not landed yet: a skeleton row
		// Drawn on the row of the step that produced it, so this row doesn't render content. It is still an element, because the
		// virtualizer positions and scrolls to one element per row.
		if (carried(this.#run.rowAt(index))) return html`<div class="carried"></div>`;
		const concern = SHU_CONCERNS[index === 0 ? "monitor-log-row-first" : "monitor-log-row"];
		let cls = r.level === "error" ? " error" : r.level === "warn" ? " warn" : "";
		if (this.#timeline.cursor !== null) {
			if (this.#timeline.isFuture(r.timestamp)) cls += ` ${TIME_SYNC_CLASS.FUTURE}`;
			if (index === this.#currentIdx) cls += ` ${TIME_SYNC_CLASS.CURRENT}`;
		}
		// Where the step ran, how long it took, and what it had to hold to run: its own record states all of it, so a row
		// states it rather than being paired with a separate account of the same act. A row states the held action that allowed
		// the step, so the rows mentioning a capability are exactly the acts a caller's capability allowed.
		const dispatch = r.line?.dispatch;
		const tookMs = r.line?.tookMs;
		const dispatchText = dispatch ? html`${dispatch.via}${dispatch.on ? html` ${originLink(dispatch.on)}` : ""}${tookMs === undefined ? "" : ` ${tookMs}ms`}` : "";
		const allowed = r.line?.action?.allowed;
		const holder = r.line?.action?.holder;
		const capability = allowed ? html`${SYMBOLS.allowed.glyph} ${actionRef(allowed)}${holder ? html` ${recordRef(principalAddress(holder))}` : ""}` : "";
		// What the step produced, beside its words: the row of the step a reader sees is where a screenshot taken during it
		// is shown, and pressing one opens the image itself.
		const produced = r.produced?.length
			? html`<span class="produced" data-concern=${SHU_CONCERNS["monitor-produced"]}>${r.produced.map((one) => externalLinkTpl(artifactAt(one.url, MONITOR_SOURCE), html`<img src=${artifactAt(one.url, MONITOR_SOURCE)} alt=${one.what} loading="lazy" decoding="async" />`, { title: one.what }))}</span>`
			: "";
		// A substep names which step it was run to carry out, and reading that step from here is the same act as reading
		// its own row: a reader shown a step of the machinery is one press from the step of the feature that ran it.
		const stepPath = r.partOf
			? html`<span class="seqpath">[<span class="established-by" title="the step this was run to carry out">${stepPathTpl(r.partOf, r.partOf.join("."), pageConcern("monitor-established-by"))}</span>${(r.path ?? []).slice(r.partOf.length).map((n) => `.${n}`)}] </span>`
			: r.path
				? html`<span class="seqpath">[${r.path.join(".")}] </span>`
				: "";
		return html`<div class="log-row${cls}" data-concern=${concern}>
			<span class="time-group" data-concern=${SHU_CONCERNS["moment"]} @click=${this.onTimeClick(r.timestamp)}>${stepPath}<span class="time">${r.time}</span></span>
			<span class="row-content" @click=${this.onRowClick(r)}>${r.status === RECORDED_STATUS.running ? stagesFigureTpl([{ what: r.step, status: STAGE_STATUS.running, after: [] }], { named: false }) : html`<span class="icon" title=${r.symbol.title}>${r.symbol.glyph}</span>`} <span class="step">${r.step}</span> <span class="msg">${r.message}</span>${dispatchText ? html` <span class="dispatch">${dispatchText}</span>` : ""}${capability ? html` <span class="capability" title="the held action that allowed this step">${capability}</span>` : ""}${produced}</span>
		</div>`;
	};
}

defineElement(SHU_TAG.MONITOR_COLUMN, ShuMonitorColumn);
