/**
 * <shu-document-column>: actuality as an academic-paper document: the events of its levels rendered as headings, step lines,
 * prose, and embedded artifacts. It reads actuality the way every event view does (event-source): one source per level,
 * spanning all of actuality by index, paged in as the reader reaches for a region, bounded in what it caches, live events
 * taking their place at the edge. One row per event. An event's blocks (document-blocks) are generated a page at a time
 * from the cached events of that page and given to the events they came from, so only what is cached is rendered and an
 * arbitrarily long run stays reachable from its first heading to its live edge, without requesting an event twice. Time-cursor
 * dimming, click-to-scrub, jump-to-row from another view, and failed-step glyphs on the rail all operate on the rows.
 * Product views are embedded inside their row (once per element, so the virtualizer recycling a row does not re-open it).
 */
import { decorative } from "./accessible-attributes.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { externalLinkMarkup } from "./ref-navigation.js";
import { html, css, unsafeCSS, type TemplateResult } from "lit";
import { ARTIFACT_SANDBOX } from "@haibun/core/lib/domains/run-artifact.js";
import * as z from "zod";
import { asMarkup, joinedHtml, markupName, NO_HTML, safeHTML, safeMarkup, type TSafeHtml } from "../derivations/safe-html.js";
import { sanitizedHtml } from "../derivations/sanitized-html.js";
import { SHOW_CONTROLS_FIELD, ShuElement, type TLinkedData } from "./shu-element.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG, TIME_SYNC_CLASS } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { shuBaseStyles, SHU_METADATA_CSS } from "./styles.js";
import { carriedArtifacts, generateDocumentMarkdown, stepAncestors, stepShowing } from "@haibun/core/lib/domains/document-content.js";
import "./shu-artifact-frame.js";
import { ShuArtifactFrame } from "./shu-artifact-frame.js";
import { ROW_PLACE, type ShuVirtualColumn, virtualColumnCss } from "./shu-virtual-column.js";
import "./shu-virtual-column.js";
import { atLiveEdge, ActualityController, type ActualitySource, type TEventRecord } from "../client-cache/controllers/actuality-controller.js";
import { renderedAt } from "../client-cache/derivations/rendered-rows.js";
import type { WindowedSource } from "../derivations/windowed-source.js";
import { splitDocumentBlocks, finalizeBlocks, blocksByEvent, blockText, isArtifactOf, type TDocBlock } from "../derivations/document-blocks.js";
import { cursorMark, rowAtCursor, rowTimeClass, timedRows, type TTimedRows, type TScrollMarker } from "../derivations/rail.js";
import { type THaibunEvent, type TArtifactEvent, HaibunLogLevelSchema, HAIBUN_LOG_LEVELS, RECORDED_STATUS, EVENT_KIND } from "@haibun/core/lib/domains/protocol.js";
import { eventMarkerStyle } from "../derivations/event-marker.js";
import "./shu-json-tree.js";
import { refContext } from "../controllers/catalog-controller.js";
import { artifactUrl } from "../controllers/artifact-controller.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { TimelineViewController } from "../controllers/timeline-view-controller.js";
import { renderRefBody } from "../derivations/markdown-render.js";
import { unavailableOrEmpty } from "./empty-state.js";
import { actualityStepsNext, actualityUnavailable } from "./actuality-states.js";
import { AS_DOCUMENT } from "@haibun/core/lib/domains/vocabularies.js";

/** The class of a row that shows a moment of actuality: an event with blocks, which is a column item. */
const MOMENT_CLASS = "moment";
const DocumentColumnSchema = z.object({ level: z.enum(HAIBUN_LOG_LEVELS), showControls: z.boolean() });

/** The attribute that names an artifact's address, and the element of a JSON tree, which the page's code states. */
const ARTIFACT_ATTR = asMarkup(markupName(SHU_ATTR.DATA_ARTIFACT));
const JSON_TREE = asMarkup(markupName(SHU_TAG.JSON_TREE));
const SANITIZE_OPTS = {
	// `kind`/`linktarget`/`text` carry the shu-ref reference (a `#Type` link the refLinksPlugin rewrote); DOMPurify
	// lowercases attribute names, so `linkTarget` is allowlisted as `linktarget`.
	ADD_ATTR: [
		"style",
		"data-depth",
		"data-nested",
		"data-instigator",
		"data-show-symbol",
		"data-id",
		"data-time",
		"data-raw-time",
		"data-heading",
		"data-concern",
		"data-concern-key",
		"data-action",
		"data-has-artifacts",
		"data-ids",
		"kind",
		"linktarget",
		"text",
	],
	ADD_TAGS: ["div", "shu-ref"],
};

/** One row of the document: an event of actuality at its index, and the blocks it produced. */
type TDocRow = { index: number; event: TEventRecord; blocks: TDocBlock[] };
/** The rows of one page of actuality, with what they were built from: how many events of the page were cached, and the first
 *  and last of them, so a page that grew (the live edge) or changed (another run's, fetched again) is built again and an
 *  unchanged one never is, distinguished in constant time. */
type TPageRows = { cached: number; first: TEventRecord; last: TEventRecord; rows: TDocRow[] };

/** How many pages of rows are cached built: the cached pages are bounded the same way, so the rows of what is cached are
 *  available and the rows of what was paged out go with it. */
const BUILT_PAGES = 24;
/** How far ←/→ from a thumbnail walks through pages without one before giving up: a bound, not a hang. */
const MAX_FRAME_HOPS = 50;
const FRAME_ORDINAL = /data-frame-ordinal="(\d+):(\d+)"/g;

/** A mark on the rail for every step that failed, so a reader jumps to it in a long run without scrolling for it.
 *  The mark is placed on the step's own row (its start, which carries its blocks), found from the end that failed. Its
 *  glyph comes from the shared marker vocabulary, so a nested call's failure and a handed-out call are marked as what
 *  they are rather than as actuality failing. */
function markersOf(rows: ReadonlyArray<{ index: number; event: TEventRecord }>): TScrollMarker[] {
	const markers: TScrollMarker[] = [];
	for (const { index, event } of rows) {
		// A step is one row, so a failed step marks the rail where that row is.
		if (event.kind !== EVENT_KIND.lifecycle || event.status !== RECORDED_STATUS.failed) continue;
		const { icon, color } = eventMarkerStyle(event);
		markers.push({ index, id: event.id, icon, color, label: `${String(event.in ?? "")} failed` });
	}
	return markers;
}

/** The document's window of a reading: its rows, the rail's marks over them, and the rows the time cursor reads. */
type TDocWindow = { rows: Array<{ index: number; event: TEventRecord }>; marks: TScrollMarker[]; timed: TTimedRows };

/** What the document reads, which its wait states. */
const ACTUALITY_DOCUMENT = "actuality's document";

export class ShuDocumentColumn extends ShuElement<typeof DocumentColumnSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** The instant this view shows, which is the page's time cursor or the moment `data-snapshot-time` states. */
	readonly #timeline = new TimelineViewController(this);
	// This view reads actuality at its level, spanning all of it by index (event-source): the rail is actuality's
	// extent, any region of it pages in on demand, the cached pages are bounded, and live events take their place
	// as they arrive. One source per level, shared across views, swapped when the level changes.
	/** The reading this view reads, made when it connects: a view constructed and never connected would otherwise
	 *  leave a reading of the actuality that a view doesn't read. */
	#runs = new ActualityController<TDocWindow>(this, (run) => this.#windowOf(run));
	#source: WindowedSource<TDocRow> = this.#rowsOver(() => this.#run);
	#pages = new Map<number, TPageRows>();
	#windowRows: Array<{ index: number; event: TEventRecord }> = []; // the rows of the window a reader is looking at, read once per update
	#marks: TScrollMarker[] = []; // the rail's marks, derived when the window changes rather than when the rail draws
	#currentIdx = -1;
	#cursorMark = -1;

	static styles = [
		shuBaseStyles,
		virtualColumnCss,
		// Each block centres itself in a reading column (the old .document-body 80%-centred layout, per row now).
		// An event that didn't render a block at this level doesn't take room; a page not yet cached caches one line.
		// A run of per-step screenshots flows as a grid of TILE-SIZED thumbnails across the column width: fixed ~160px minimum
		// tracks (auto-fill caches the unused tracks, so a lone screenshot stays a tile instead of blowing up to the whole
		// column), each frame stretching only to its track, wrapping to new rows. The strip spans the column; the tiles stay
		// thumbnails, and the fullscreen click expands one.
		css`
			:host { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; font-family: var(--shu-font-reading); font-size: var(--shu-font-md); line-height: 1.7; color: var(--shu-fg); }
			.doc-block { max-width: var(--shu-reading-w); margin: 0 auto; padding: 0 calc(2 * var(--shu-space-5)); }
			.doc-block.doc-empty { padding: 0; }
			.doc-block.doc-skeleton { min-height: 1lh; }
			h1 { font-size: calc(2 * var(--shu-font-lg)); font-weight: 700; margin: calc(2 * var(--shu-space-5)) 0 var(--shu-space-6); padding-bottom: var(--shu-space-4); border-bottom: var(--shu-space-1) solid var(--shu-border); }
			h2 { font-size: calc(1.5 * var(--shu-font-lg)); font-weight: 600; margin: calc(var(--shu-space-6) + var(--shu-space-2)) 0 var(--shu-space-5); color: var(--shu-fg-muted); }
			h3 { font-size: calc(1.25 * var(--shu-font-lg)); font-weight: 600; margin: var(--shu-space-6) 0 var(--shu-space-4); color: var(--shu-fg-muted); }
			p { margin: var(--shu-space-3) 0; }
			.doc-row { padding: var(--shu-space-2) var(--shu-space-4); border-radius: var(--shu-radius); cursor: pointer; transition: background 0.15s; }
			.doc-row:hover { background: var(--shu-bg-hover); }
			.log-row { font-family: var(--shu-font-family); font-size: var(--shu-font-sm); font-weight: 500; color: var(--shu-fg); line-height: 1.5; border-left: var(--shu-space-1) solid transparent; padding: var(--shu-space-2) 0; margin-left: calc(2 * var(--shu-space-6)); }
			.log-row.nested { border-left-color: var(--shu-border); padding-left: var(--shu-space-3); }
			.log-row.show-connector { position: relative; }
			.log-row.show-connector::before { content: ""; position: absolute; left: calc(-1 * var(--shu-border-w)); top: 0; width: var(--shu-space-4); height: var(--shu-border-w); background: var(--shu-border); }
			.h-1 { height: var(--shu-space-5); }
			.prose-block { font-size: var(--shu-font-md); }
			.header-block { margin-top: var(--shu-space-4); }
			.artifact { margin: var(--shu-space-4) 0 var(--shu-space-4) calc(2 * var(--shu-space-6)); }
			.json-block { font-family: var(--shu-font-family); font-size: var(--shu-font-sm); background: var(--shu-bg-soft); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); padding: var(--shu-space-4) var(--shu-space-5); overflow-x: auto; max-height: 20lh; overflow-y: auto; }
			img { display: block; }
			.feature-artifacts, .standalone-artifact, .thumb-row { margin-left: calc(2 * var(--shu-space-6)); }
			.thumb-row { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(calc(10 * var(--shu-space-6)), 100%), 1fr)); gap: var(--shu-space-2); }
			.thumb-row > * { margin: 0; }
			shu-artifact-frame { margin: var(--shu-space-3) 0; }
			.doc-controls { padding: var(--shu-space-2) var(--shu-space-4); ${unsafeCSS(SHU_METADATA_CSS)} flex-shrink: 0; }
			:host(:not([data-show-controls])) .doc-controls { display: none; }
		`,
	];

	static persistFields = ["level", "showControls"] as const;

	constructor() {
		super(DocumentColumnSchema, { level: "log", showControls: false });
	}

	/** When actuality began, as actuality's source holds it: the epoch from which every row's raw time is measured. */
	get #first(): number {
		return this.#run.extent().first ?? 0;
	}

	/** Actuality document as an as:Document, with what is cached rendered to markdown (mirrors what the column shows). */
	summarizeForContext(): TLinkedData | null {
		const events = this.#windowRows.map((r) => r.event) as unknown as THaibunEvent[];
		if (events.length === 0) return null;
		const { md } = generateDocumentMarkdown(events, this.state.level, this.#first);
		return { "@id": "view:document-log", "@type": AS_DOCUMENT, name: "actuality document shown in this column, as markdown", content: md };
	}

	protected override onConnected(): void {
		this.#readRun();
		// A framed row a reader clicked in another view requests the document to scroll to that instant and reveal the row.
		this.autoListen(this, SHU_EVENT.CURSOR_TO_ROW, (e) => this.jumpToRow((e as CustomEvent<{ row: Element }>).detail.row));
		// ←/→ from an expanded thumbnail: only this column can navigate all of actuality, since the off-screen frames are not in the DOM.
		this.autoListen(this, SHU_EVENT.FRAME_NAV, (e) => void this.#frameNav((e as CustomEvent<{ dir: number; from: HTMLElement }>).detail));
	}

	/** Read actuality at the level now shown: one source per level, shared across views, swapped when the level changes. */
	#readRun(): void {
		// The document reads the steps a reader wrote, so it doesn't read the steps run to carry them out.
		const run = this.#runs.read(this.state.level, false);
		this.#pages.clear();
		this.#source = this.#rowsOver(() => run);
	}

	get #run(): ActualitySource {
		return this.#runs.source;
	}

	/** A WindowedSource of rows over actuality source: actuality's extent, each cached event as a row, the rest undefined
	 *  until their page lands. The rail marks come from the cached rows. */
	#rowsOver(run: () => ActualitySource): WindowedSource<TDocRow> {
		return {
			count: () => run().count(),
			rowAt: (i) => this.#rowAt(i),
			ensureRange: (a, b) => run().ensureRange(a, b),
			subscribe: (cb) => run().subscribe(cb),
			markers: () => this.#marks,
			// A row of zero height, taken from what the row renders rather than from the record behind it: a row without
			// blocks doesn't draw, and every other row is measured when it renders. A virtualizer given the rows that are
			// empty estimates the rest steadily, which is what keeps the rail thumb from resizing as a reader scrolls.
			// A page that is not built doesn't return a height, so rowSize doesn't build a page to return a row's height.
			rowSize: (i) => {
				const size = this.#run.pageSize;
				const p = Math.floor(i / size);
				const row = this.#pages.get(p)?.rows[i - p * size];
				return row !== undefined && row.blocks.length === 0 ? 0 : undefined;
			},
		};
	}

	#rowAt(i: number): TDocRow | undefined {
		const p = Math.floor(i / this.#run.pageSize);
		return this.#pageRows(p)?.rows[i - p * this.#run.pageSize];
	}

	/** The rows of page `p`, built from the events of it cached contiguously from its start, and cached until the page caches
	 *  more (the live edge growing) or other events (a new run); undefined when the page doesn't have a cached event. */
	#pageRows(p: number): TPageRows | undefined {
		const size = this.#run.pageSize;
		const start = p * size;
		const end = Math.min(start + size, this.#run.count());
		const cached = this.#pages.get(p);
		// Still the page that was built: the same first and last events are cached, and the page doesn't cache more events (three
		// reads, not a walk of the page, for every row the virtualizer requests).
		if (
			cached &&
			this.#run.rowAt(start) === cached.first &&
			this.#run.rowAt(start + cached.cached - 1) === cached.last &&
			(start + cached.cached >= end || this.#run.rowAt(start + cached.cached) === undefined)
		)
			return cached;
		const events: TEventRecord[] = [];
		for (let i = start; i < end; i++) {
			const e = this.#run.rowAt(i);
			if (!e) break;
			events.push(e);
		}
		if (events.length === 0) {
			this.#pages.delete(p);
			return undefined;
		}
		const built = { cached: events.length, first: itemAt(events, 0), last: itemAt(events, events.length - 1), rows: this.#buildRows(p, start, events) };
		this.#pages.set(p, built);
		if (this.#pages.size > BUILT_PAGES)
			for (const q of [...this.#pages.keys()].sort((a, b) => Math.abs(b - p) - Math.abs(a - p)).slice(0, this.#pages.size - BUILT_PAGES)) this.#pages.delete(q);
		return built;
	}

	/** One page of events as rows: the document markdown of those events (headings, step lines, prose, artifact holders),
	 *  rendered, sanitized, split into blocks, finalized (artifacts filled, reader classes, thumbnail strips stamped with
	 *  this page's name), and each block given to its own event. Raw times are from actuality's start, so rows of
	 *  every page share one epoch. */
	#buildRows(p: number, start: number, events: TEventRecord[]): TDocRow[] {
		const typed = events as unknown as THaibunEvent[];
		const html = sanitizedHtml(renderRefBody(generateDocumentMarkdown(typed, this.state.level, this.#first).md, refContext), SANITIZE_OPTS);
		// The artifacts this page's step rows carry, and this page's artifacts that a row doesn't carry, by id.
		const artifactsById = carriedArtifacts(typed);
		for (const e of typed) if (e.kind === "artifact") artifactsById.set(e.id, e);
		const blocks = finalizeBlocks(
			splitDocumentBlocks(html),
			(id) => {
				const artifact = artifactsById.get(id);
				return artifact ? this.renderArtifact(artifact) : NO_HTML;
			},
			`${p}:`,
		);
		const per = blocksByEvent(events, blocks);
		return events.map((event, i) => ({ index: start + i, event, blocks: itemAt(per, i) }));
	}

	/**
	 * The rows of the window a reader is looking at, in index order: what the rail marks, the cursor and the summary
	 * read. A row here is the record and its position, which is all that any of those read of it. What a row LOOKS like is
	 * built a page at a time, when a page is rendered, so a window of any length is one read rather than the whole
	 * document being written out on every update.
	 */
	#windowOf(run: ActualitySource): TDocWindow {
		const rows: Array<{ index: number; event: TEventRecord }> = [];
		for (const { from, to } of run.cachedRanges())
			for (let i = from; i < to; i++) {
				const event = run.rowAt(i);
				if (event) rows.push({ index: i, event });
			}
		return { rows, marks: markersOf(rows), timed: timedRows(rows.map(({ index, event }) => ({ index, timestamp: renderedAt(event) }))) };
	}

	/** The rows already built, which is what a reader can see: what a jump or a heading link searches. */
	#builtRows(): TDocRow[] {
		return [...this.#pages.values()].flatMap((page) => page.rows);
	}

	protected willUpdate(): void {
		// The window, its marks and the cursor's row derive from the reading once per change of it, rather than when the
		// rail draws: the rail reads its marks on every frame a reader scrolls, and a cursor at the live edge isn't placed on
		// a row. A move of the cursor finds its row by a binary search of the window's times.
		const { rows, marks, timed } = this.#runs.derived;
		this.#windowRows = rows;
		this.#marks = marks;
		const cursor = this.#timeline.cursor;
		this.#currentIdx = rowAtCursor(timed, cursor);
		this.#cursorMark = cursorMark(this.#currentIdx, this.#run.count(), cursor);
	}

	/** Scrub the global time cursor to a row's instant and highlight it here; never scrolls (a click lands on a row in
	 *  view). The newest instant is the live edge: the cursor there is null, every view following, like the slider at its end. */
	private cursorToRow(rawTime: number): void {
		const absTime = this.#first + rawTime;
		this.#timeline.movePage(atLiveEdge(absTime) ? null : absTime); // the setter fires onTimeSync → requestUpdate
		this.requestUpdate(); // refresh even when the value is unchanged (the setter no-ops an equal value)
	}

	/** A click in a row scrubs to that row. A click on a link to a heading of this document scrolls to that heading
	 *  instead: the reader requested another place in actuality, not the moment of the row they clicked. A link naming
	 *  anything else is left alone, so a link out of the document still leads out of it. */
	private onBlockClick(e: Event, rawTime: number): void {
		const href = (e.composedPath().find((n) => n instanceof HTMLAnchorElement) as HTMLAnchorElement | undefined)?.getAttribute("href") ?? "";
		if (href.startsWith("#") && this.#goToHeading(href.slice(1))) return e.preventDefault();
		this.cursorToRow(rawTime);
	}

	/** Enter on a focused moment scrubs to it, as a press on it does. A key in a link the moment holds stays with the link. */
	#onMomentKey(e: KeyboardEvent, rawTime: number): void {
		if (e.key !== "Enter" || e.composedPath()[0] !== e.currentTarget) return;
		e.preventDefault();
		this.cursorToRow(rawTime);
	}

	/** The drawn moments, each a column item. */
	override items(): readonly HTMLElement[] {
		return [...this.renderRoot.querySelectorAll<HTMLElement>(`.${MOMENT_CLASS}`)];
	}

	/** Scroll to the heading a link names, and return whether the cached part of this document has one. The heading's own name is
	 *  the handle, stamped on its block when the page was built (headingAnchor), so a feature can link to its own scenarios. */
	#goToHeading(anchor: string): boolean {
		if (anchor === "") return false;
		const stamp = `data-heading="${anchor}"`;
		const row = this.#builtRows().find((r) => r.blocks.some((b) => b.html.includes(stamp)));
		if (!row) return false;
		this.#revealRow(row, "start");
		return true;
	}

	#rawTimeOf = (row: TDocRow): number => row.event.timestamp - this.#first;

	/** Scrub to a row and scroll it into view: the one deliberate scroll. */
	#revealRow(row: TDocRow, position: "start" | "center"): void {
		this.cursorToRow(this.#rawTimeOf(row));
		this.#virtualColumn()?.scrollToIndex(row.index, position);
	}

	#virtualColumn(): ShuVirtualColumn | null {
		return this.shadowRoot?.querySelector("shu-virtual-column") ?? null;
	}

	/** Scrubs to and reveals the row another view refers to, by a block element's `data-id` or an artifact frame's
	 *  `data-step-id`. The row is the first cached row whose event id is in that id's ancestor list, the rule the document
	 *  uses to attach an artifact. An expanded frame's caption is set to that row's line, and the cursor moves to the row. */
	private jumpToRow(row: Element): void {
		const named = row.getAttribute("data-step-id") ?? row.getAttribute("data-id") ?? "";
		const rows = named === "" ? [] : this.#builtRows().filter((r) => r.blocks.length > 0);
		const id = stepAncestors(named).find((a) => rows.some((r) => r.event.id === a));
		const hit = rows.find((r) => r.event.id === id);
		if (!hit) return;
		// An expanded frame covers the column and is shown already, so its step's row is scrubbed to and not scrolled to: a
		// scroll would take the frame's own row out of the rendered window, and the frame with it.
		if (!(row instanceof ShuArtifactFrame)) return this.#revealRow(hit, "center");
		const own = hit.blocks.find((b) => b.id === id);
		if (own) row.showStep(blockText(own));
		this.cursorToRow(this.#rawTimeOf(hit));
	}

	/** The thumbnail frames a page of rows caches, in order, each with the row it is in: stamped `page:ordinal` when the page was built. */
	#framesOf(p: number): Array<{ row: TDocRow; stamp: string }> {
		const rows = this.#pageRows(p)?.rows ?? [];
		return rows.flatMap((row) => row.blocks.flatMap((b) => [...b.html.matchAll(FRAME_ORDINAL)].map((m) => ({ row, stamp: `data-frame-ordinal="${m[1]}:${m[2]}"` }))));
	}

	/** ←/→ from an expanded thumbnail: move to the previous/next thumbnail in ALL of actuality, not just the rendered window.
	 *  Each frame carries its page and ordinal in it, stamped at build; the neighbour is found in the same page, or the
	 *  next page with a thumbnail in that direction is delivered in and its nearest end taken; the row is scrolled into the
	 *  virtualizer's window and its rendered frame expanded once it exists. */
	async #frameNav({ dir, from }: { dir: number; from: HTMLElement }): Promise<void> {
		const [pStr, nStr] = (from.getAttribute("data-frame-ordinal") ?? "").split(":");
		let p = Number(pStr);
		let n = Number(nStr) + dir;
		if (!Number.isInteger(p) || !Number.isInteger(n) || dir === 0) return;
		const size = this.#run.pageSize;
		let frames = this.#framesOf(p);
		for (let hops = 0; (n < 0 || n >= frames.length) && hops < MAX_FRAME_HOPS; hops++) {
			p += dir;
			if (p < 0 || p * size >= this.#run.count()) return; // at actuality's first/last thumbnail, so the view doesn't move
			await this.#run.ensureRange(p * size, Math.min((p + 1) * size, this.#run.count()));
			frames = this.#framesOf(p);
			n = dir < 0 ? frames.length - 1 : 0;
		}
		const target = frames[n];
		if (!target) return;
		(from as ShuArtifactFrame).setFullscreen(false);
		this.#virtualColumn()?.scrollToIndex(target.row.index, ROW_PLACE.CENTER);
		// The virtualizer renders the scrolled-to row asynchronously; wait for the target frame to exist, bounded.
		for (let tries = 0; tries < 60; tries++) {
			const frame = this.shadowRoot?.querySelector(`shu-artifact-frame[${target.stamp}]`) as ShuArtifactFrame | null;
			if (frame) return frame.setFullscreen(true);
			await new Promise((r) => requestAnimationFrame(r));
		}
	}

	render(): TemplateResult {
		return html`
			<div class="doc-controls">
				<label>level <select @change=${this.onLevelChange}>
					${HAIBUN_LOG_LEVELS.map((l) => html`<option value=${l} ?selected=${l === this.state.level}>${l}</option>`)}
				</select></label>
			</div>
			${
				// U-DECISION: a document without an event at its level states what it reads while it reads, then that actuality doesn't hold
				// one, or why actuality couldn't be read, through the one pathway, with the monitor as its next operation.
				this.#source.count() === 0
					? unavailableOrEmpty(this.#run.loaded, ACTUALITY_DOCUMENT, actualityUnavailable(this.#run), {
							message: "Actuality doesn't hold an event at this level.",
							next: actualityStepsNext(),
						})
					: html`<shu-virtual-column data-concern=${SHU_CONCERNS["document-view"]} .cursor=${this.#cursorMark} .source=${this.#source} .renderRow=${(i: number, r: unknown) => this.#renderRow(i, r)} ?follow=${true}></shu-virtual-column>`
			}
		`;
	}

	/** One event's row: its blocks as rendered; a skeleton while its page is not cached; an event that didn't produce a block at
	 *  this level (a step's end, a trace) is an empty row, so actuality's index space is the column's. */
	#renderRow = (i: number, row: unknown): TemplateResult => {
		const r = row as TDocRow | undefined;
		if (!r) return html`<div class="doc-block doc-skeleton" ${decorative()}></div>`;
		const id = r.event.id;
		if (r.blocks.length === 0) return html`<div class="doc-block doc-empty" data-id=${id}></div>`;
		const ts = r.event.timestamp;
		const t = rowTimeClass(ts, i, this.#timeline.cursor, this.#currentIdx);
		const cls = `doc-block ${MOMENT_CLASS}${t === "future" ? ` ${TIME_SYNC_CLASS.FUTURE}` : t === "current" ? ` ${TIME_SYNC_CLASS.CURRENT}` : ""}`;
		const rawTime = ts - this.#first;
		return html`<div class=${cls} data-id=${id} data-concern=${SHU_CONCERNS["moment"]} tabindex="-1" @click=${(e: Event) => this.onBlockClick(e, rawTime)} @keydown=${(e: KeyboardEvent) => this.#onMomentKey(e, rawTime)}>
			${safeHTML(joinedHtml(r.blocks.map((b) => b.html)))}
		</div>`;
	};

	private renderArtifact(artifact: TArtifactEvent): TSafeHtml {
		const artifactPath = artifactUrl(artifact);
		// A frame's data-step-id holds the id of the step whose row carries its artifact, or the id of the step that produced it where
		// a row doesn't carry it. The fullscreen caption and the time cursor read it.
		const step = stepShowing(artifact);
		const at = String(artifactPath);
		if (isArtifactOf(artifact, "image")) {
			// Decoded off the thread that draws the page: a strip holds many tiles, and each is a screenshot of a whole page.
			return safeMarkup`<shu-artifact-frame class="thumb" data-step-id="${step}"><img ${ARTIFACT_ATTR}="${at}" loading="lazy" decoding="async" /></shu-artifact-frame>`;
		}
		if (isArtifactOf(artifact, "html"))
			return safeMarkup`<shu-artifact-frame data-step-id="${step}"><iframe ${ARTIFACT_ATTR}="${at}" loading="lazy" sandbox="${ARTIFACT_SANDBOX}" style="width:100%;min-height:80vh;border:none;"></iframe></shu-artifact-frame>`;
		if (isArtifactOf(artifact, "json"))
			return safeMarkup`<shu-artifact-frame data-step-id="${step}"><div class="json-block"><${JSON_TREE}>${JSON.stringify(artifact.json)}</${JSON_TREE}></div></shu-artifact-frame>`;
		if (isArtifactOf(artifact, "file"))
			return artifactPath
				? safeMarkup`<shu-artifact-frame data-step-id="${step}" caption="${String(artifact.path)}">${externalLinkMarkup(artifactPath, String(artifact.path))}</shu-artifact-frame>`
				: safeMarkup`<shu-artifact-frame data-step-id="${step}" caption="${String(artifact.path)}">${String(artifact.path)}</shu-artifact-frame>`;
		return NO_HTML;
	}

	private onLevelChange(e: Event): void {
		this.setState({ level: HaibunLogLevelSchema.parse((e.target as HTMLSelectElement).value) });
		this.#readRun(); // another level is another source: actuality at that level
	}
}

defineElement(SHU_TAG.DOCUMENT_COLUMN, ShuDocumentColumn);
