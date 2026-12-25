/**
 * <shu-virtual-column>: a scrolling column that materializes only its visible window over any WindowedSource, paired
 * with the custom glyph scrollbar. The one virtualization host every row-list column uses: give it a `source` and a
 * `renderRow`; it renders O(viewport) rows regardless of the total (tested to millions), pages data in on demand, and
 * paints the rail with position and annotation-marker glyphs. Light DOM, so the same element can also be layered over
 * the polymorphic view canvas as an overlay (the a-frame path); the WindowedSource it reads can equally drive a 3D rail.
 *
 * It owns scrolling but not the data: `visibilityChanged` from the virtualizer sets the window and prefetches it; the
 * scrollbar emits `scroll-to-index` and the virtualizer scrolls. Live-follow is the shared `ScrollFollowController` (the
 * one tested tailing kit every timeline view uses): the jump-to-edge is scrollToIndex(last, "end") re-issued until the window
 * reaches the last row, real reader input (wheel/touch, rail seek) pauses the tail, the window reaching the last row
 * resumes it, and the `timeCursor` signal reaching the live edge (null) re-engages it.
 *
 * It renders in LIGHT DOM, like lit-virtualizer itself, so the HOST column's shadow holds the whole subtree and the
 * host's row styles reach the virtualized rows (a shadow-DOM wrapper would trap them). The host includes
 * `virtualColumnCss` in its own `static styles` for the layout the element needs; the rows are styled by the host.
 */
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, nothing, type TemplateResult, type CSSResultGroup } from "lit";
import { property } from "lit/decorators.js";
import { ref, createRef } from "lit/directives/ref.js";
import "@lit-labs/virtualizer";
import type { LitVirtualizer } from "@lit-labs/virtualizer/LitVirtualizer.js";
import { knownSizeFlow } from "./known-size-flow.js";
import type { VisibilityChangedEvent } from "@lit-labs/virtualizer/events.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { railTotalAndWindow } from "./annotation-rail.js";
import { VIEW_THUMB_BLIP, VIEW_SCROLL_BLIP, VIEW_WINDOW_BLIP, READER_INPUT_WINDOW_MS } from "../../domains/blips.js";
import { SCROLL_TO_INDEX } from "./shu-scrollbar.js";
import type { TScrolledPart } from "../domains/entry-places.js";
import type { WindowedSource } from "../derivations/windowed-source.js";
import type { TScrollMarker, TWindow } from "../derivations/rail.js";
import { visibleWindow, convergeTarget, converged, lastShownRow, viewportShare, MAX_CONVERGE, type TConvergence } from "../derivations/rail.js";
import { ScrollFollowController } from "../controllers/scroll-follow-controller.js";
import { recordViewBlip } from "../controllers/blip-controller.js";
import { FOLLOW_EDGE_SLACK_PX } from "../domains/scroll-follow.js";
import { indexAfterKey } from "../derivations/item-steps.js";
import { decorative, tablePart } from "./accessible-attributes.js";
import type { TABLE_ROLE } from "../../domains/aria.js";

/** Paint one row: the absolute `index` and its data (`undefined` when the source has not fetched it yet, return a
 *  skeleton). */
type TVirtualRow = (index: number, row: unknown) => TemplateResult;

/** The reason lit-virtualizer gives as it rejects its pending layout, once it leaves the document. */
const VIRTUALIZER_LEFT = "disconnected";

/** Layout the element needs, for the HOST column to include in its own `static styles`: the element renders in light DOM
 *  (so it doesn't have shadow styles of its own), and the host's shadow holds its subtree, where these rules and the host's
 *  own row rules both apply. */
// The virtualizer owns scrolling; its native scrollbar is hidden because the custom rail drives and reads it.
// Serving as a column's spine: the rail takes the strip's height, caches its own width, and stays flush against the
// column's edge: the same width at the same place as when the column is open, so collapsing does not move it.
export const virtualColumnCss: CSSResultGroup = css`
	shu-virtual-column { display: flex; min-height: 0; flex: 1; }
	shu-virtual-column lit-virtualizer { flex: 1; min-height: 0; overflow: auto; scrollbar-width: none; -ms-overflow-style: none; }
	shu-virtual-column lit-virtualizer::-webkit-scrollbar { width: 0; height: 0; }
	shu-virtual-column[spine] .spine-rail { display: flex; flex: 1; min-height: 0; justify-content: flex-end; }
`;

/** Fired (bubbling, composed) when the visible window over the source moves: its first row, how many are visible, and the
 *  source's count. A host that pages its data listens for this to widen what it caches as the reader nears the top. */
export const WINDOW_CHANGED = "shu-window-changed";
/** Where a row the column scrolls to stands in its window. */
export const ROW_PLACE = { START: "start", CENTER: "center", END: "end" } as const;
type TRowPlace = (typeof ROW_PLACE)[keyof typeof ROW_PLACE];
/** The keys that take a reader to the first row and the last, and where the row stands in the window. */
const EDGE_KEYS: Readonly<Record<string, TRowPlace>> = { Home: ROW_PLACE.START, End: ROW_PLACE.END };
/** A row the reader is taken to, where it stands in the window, and how far its top is from the window's, in pixels, where it stands first. */
type TPlace = { readonly row: number; readonly at: TRowPlace; readonly from: number };
type WindowChangedDetail = { first: number; visible: number; total: number };

export class ShuVirtualColumn extends ShuElement<typeof EmptyStateSchema> {
	constructor() {
		super(EmptyStateSchema);
	}

	/** The hosting column summarizes its data for a conversation; this element is just the scroller shell. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	@property({ attribute: false }) accessor source: WindowedSource<unknown> | null = null;
	@property({ attribute: false }) accessor renderRow: TVirtualRow = () => html``;
	/** What names the record a row shows, which a host whose rows show records states, so a row's element, with what a reader opened or typed in
	 *  it, stays with its record as rows move. A row it doesn't name is drawn by its place. */
	@property({ attribute: false }) accessor rowKey: (row: unknown) => string | undefined = () => undefined;
	/** Whether this view tails at all: its live-log capability (a monitor's tail toggle). When on, the follow kit's rules
	 *  determine moment to moment whether to stick to the live edge; when off, the view never auto-scrolls. */
	@property({ type: Boolean }) accessor follow = false;

	/** Serving as its column's spine: render the rail and not the rows. The element itself stays, which is the point:
	 *  the window it is showing is its own field, so collapsing a column does not lose where the reader was. */
	@property({ type: Boolean }) accessor spine = false;

	/** The row at the shared time cursor, or -1 where the cursor isn't on a row. Passed straight to the rail, which draws it: this column
	 *  reads rows, not time, so it carries the index its host computed rather than computing one. */
	@property({ attribute: false }) accessor cursor = -1;

	/** The role the rows' container takes where the host states its rows as part of a structure, as a table's rows are its rowgroup. */
	// U-DECISION: rows a host states as a table's rowgroup take that role on the scroller, which keeps its focus, and the rail is
	// hidden from assistive technology there: a table holds rows alone, and each row's aria-rowindex against the table's
	// aria-rowcount states the position the rail draws.
	@property({ attribute: false }) accessor rowsRole: typeof TABLE_ROLE.rowgroup | undefined = undefined;

	/** Light DOM: the virtualized rows must be styled by the host column, and lit-virtualizer itself renders in light DOM. */
	createRenderRoot(): HTMLElement {
		return this;
	}

	#virt = createRef<LitVirtualizer>();
	// Live-follow: the jump-to-edge is the virtualizer's scrollToIndex(last, "end"), re-issued while the reported window is
	// still short of the last row (each pass measures further down, converging on the true bottom). PAUSE comes only from
	// real reader input, a wheel/touch scroll or a rail seek, never from scroll events or the virtualizer's pin state:
	// its estimated scroll-height and rebuild-time corrections make both misreport the follow's own motion as a reader
	// scrolling away, which false-paused the tail. RESUME is the reported window reaching the last row again.
	#follow = new ScrollFollowController(this, () => this.#scrollToEnd());
	// The rows' layout: the source's word on which rows don't render content, so those don't take room and do not drag the estimate
	// of the rows not yet measured. One specifier for the element's life: a new one would make the virtualizer start over.
	#layout = knownSizeFlow((i) => this.source?.rowSize?.(i));
	#window: TWindow = { first: 0, visible: 0 };
	#viewportFraction: number | undefined;
	#measureQueued = false;
	/** The live edge's convergence: the row count it chases and the jumps issued for it since the last row showed. */
	#convergence: TConvergence = { rows: -1, passes: 0 };
	#items: unknown[] = [];
	#itemCount = -1;
	#unsub: (() => void) | null = null;
	// Change gates for the occurrences this view records: only a movement records, so a stable reading doesn't record.
	#lastRawFraction: number | undefined;
	#lastScrollTop: number | undefined;
	#lastWindowShort: number | undefined;
	#readerInputAt = 0; // when the reader last touched the view, so a scroll can show who moved it
	// A row whose markdown loads after it renders grows past the height the layout measured it at, and the rows below it
	// keep their old positions over it. One observer over the rendered rows re-measures any that change size, so the
	// virtualizer lays each row out below the one before in every column, not only where the first measure was right.
	#rowHeights = new Map<Element, number>();
	readonly #rowGrowth = new ResizeObserver((entries) => {
		for (const entry of entries) {
			const el = entry.target;
			// The virtualizer makes a new element for a row that returns to the window, so a row that left it is let go of.
			if (!el.isConnected) {
				this.#rowGrowth.unobserve(el);
				this.#rowHeights.delete(el);
				continue;
			}
			const height = el.getBoundingClientRect().height;
			const before = this.#rowHeights.get(el);
			this.#rowHeights.set(el, height);
			if (before === undefined || before === height) continue;
			this.#virt.value?.requestUpdate();
			this.#showReturned();
		}
	});

	protected override onConnected(): void {
		this.#subscribe();
		// Listen for the rail's scroll request via the exported const, not a hardcoded event name, so a rename can't
		// silently break marker-jump. The event bubbles (composed) from the child shu-scrollbar.
		this.autoListen(this, SCROLL_TO_INDEX, this.#onScrollTo as EventListener);
		// Real reader input pauses the tail. Any wheel/touch scroll counts: one that ends back at the bottom re-engages
		// instantly via the window-reaches-last resume, so a direction check isn't needed.
		this.autoListen(this, "wheel", this.#onUserScroll, { passive: true });
		this.autoListen(this, "touchmove", this.#onUserScroll, { passive: true });
		this.autoListen(this, "pointerdown", this.#onPress);
		this.autoListen(this, "keydown", this.#onKey as EventListener);
		// Scroll does not bubble but is capturable, so one listener here sees the virtualizer scroller move.
		this.autoListen(this, "scroll", this.#onAnyScroll, { passive: true, capture: true });
	}

	/**
	 * The row a reader is on, and its position in the view. A virtualizer measures a row when it reaches it, so the
	 * content above a reader grows as they scroll up into it; a scroll position in pixels then names a different row,
	 * and the reader arrives somewhere they did not go. Holding the row they are on keeps them there while that settles.
	 */
	#held: { row: Element; from: number } | null = null;

	/** The first row the view shows, which is the one a reader is reading. */
	#topRow(scroller: HTMLElement, top: number): Element | null {
		for (const row of scroller.children) if (row.getBoundingClientRect().bottom > top + 1) return row;
		return null;
	}

	/** Hold where the reader is: only while they are reading rather than following, since a followed view is meant to
	 *  move. One measurement of the view, and one of the row it is holding: this runs on every scroll. */
	#holdPlace(): void {
		const scroller = this.#virt.value;
		if (!scroller || (this.follow && this.#follow.isFollowing)) return void (this.#held = null);
		const top = scroller.getBoundingClientRect().top;
		const row = this.#topRow(scroller, top);
		this.#held = row ? { row, from: row.getBoundingClientRect().top - top } : null;
	}

	/** Put the held row back where it was, which is what a reader sees as staying where they are. A row the reader was taken to is held once it is the first shown. */
	#keepPlace(): void {
		const scroller = this.#virt.value;
		if (!scroller || (this.follow && this.#follow.isFollowing)) return;
		const top = scroller.getBoundingClientRect().top;
		const place = this.#place;
		if (place !== null && (place.at !== ROW_PLACE.START || !this.#stands(place))) return;
		const held = place === null ? this.#held : { row: this.#topRow(scroller, top), from: place.from };
		if (!held?.row?.isConnected) return;
		const drift = held.row.getBoundingClientRect().top - top - held.from;
		if (Math.abs(drift) >= 1) scroller.scrollTop += drift;
	}

	#onAnyScroll = (e: Event): void => {
		const scroller = this.#virt.value;
		if (!scroller || e.target !== scroller) return;
		this.#holdPlace();
		// The virtualizer corrects its scroll after the row a reader was taken to stands first, without reporting another window.
		if (this.#place !== null) this.#scheduleMeasure();
		const top = scroller.scrollTop;
		const delta = this.#lastScrollTop === undefined ? 0 : top - this.#lastScrollTop;
		this.#lastScrollTop = top;
		if (delta !== 0) recordViewBlip(this, VIEW_SCROLL_BLIP, delta, { reason: Date.now() - this.#readerInputAt < READER_INPUT_WINDOW_MS ? "reader" : "system" });
		// The live edge moves on appended rows AND on content measured taller after the fact. The second case arrives as
		// exactly this event: a scroll while the reader is pinned, leaving the pane short of its end in pixels even when
		// the row window already caches the last index (recorded occurrences showed the document column settling 1396px
		// short that way, index-converged and pixel-drifted). Re-stick once this move has landed; a stick that doesn't
		// move the view doesn't emit a scroll, so the chain ends by itself.
		if (this.follow && this.#follow.isFollowing)
			requestAnimationFrame(() => {
				const el = this.#virt.value;
				if (el && this.#follow.isFollowing && el.scrollHeight - (el.scrollTop + el.clientHeight) > FOLLOW_EDGE_SLACK_PX) this.#follow.stick();
			});
	};

	protected override onDisconnected(): void {
		this.#unsub?.();
		this.#unsub = null;
		this.#rowGrowth.disconnect();
	}

	protected updated(changed: Map<string, unknown>): void {
		if (changed.has("source")) {
			this.#subscribe();
			this.#keepRecord(true);
			this.#showReturned();
		}
		// The window moves, so new rows render; observe each so a row that grows after it renders is measured again.
		for (const child of this.#virt.value?.children ?? []) this.#rowGrowth.observe(child);
		// Leaving the strip, the virtualizer is rendered again and starts at the top. The window survived in this
		// element, so the rows are put back under it: expanding a column returns the reader to where they were rather
		// than to the live edge.
		// Lit records a changed entry only when the value changed, so an old `true` is already a new `false`.
		if (changed.get("spine") === true && this.#window.visible > 0) {
			// Only stated here, never scrolled: the virtualizer has just been created and doesn't have a layout yet, and a request that it
			// scroll before it has one throws inside its own internals. #onVisibility drives it instead: the first
			// report is the first moment a layout exists.
			this.#returned = { row: this.#window.first, at: ROW_PLACE.START, from: 0 };
			this.#passes = 0;
		}
	}

	#subscribe(): void {
		this.#unsub?.();
		let lastCount = -1;
		this.#unsub =
			this.source?.subscribe(() => {
				this.requestUpdate();
				this.#keepRecord(false);
				// After an appended row commits, request the follow kit to stick: it jumps ONLY while the reader is still at the
				// live edge (following, cursor null), so a scrolled-up reader is left alone. Only a changed row count moves
				// the live edge; a notify that recomputed the same rows (a filter pass over a buffer that gained only
				// filtered-out events) must not re-stick, or it overrides a scroll position that a visible change didn't request.
				const count = this.#rowCount();
				const moved = count !== lastCount;
				lastCount = count;
				if (moved && this.follow) void this.updateComplete.then(() => this.#follow.stick());
				this.#showReturned();
			}) ?? null;
	}

	/** The row the reader was taken to and where it stands in the window: by the page, as the rows return from the strip, or by the key that names the first row
	 *  or the last. It holds until they move. The row is shown there each time rows arrive, change size or are laid out elsewhere: a list estimates the height of the rows it hasn't drawn, so a row it reached moves as they are
	 *  measured, and a row past the end of the rows drawn so far is reached once more are. */
	#returned: TPlace | null = null;
	/** The jumps to that row since rows last arrived or changed size, at most MAX_CONVERGE, as the live-edge convergence is bounded: a row that can't be shown
	 *  first (a log that has since been trimmed) is given up rather than scrolled to for ever. */
	#passes = 0;

	/** The row to show and where, or null where the reader moved by themselves, and until the source holds the row. */
	get #place(): TPlace | null {
		return this.#returned !== null && this.#returned.row < this.#rowCount() ? this.#returned : null;
	}

	/** The record the reader is at, by the row they were taken to or else the first row shown, with its key and its row among the source's. */
	#record: { key: string; row: unknown; at: number } | null = null;
	/** Whether the source is asked where that record is now. */
	#asked = false;

	/** Holds the record the reader is at. A reader who hasn't left the first row isn't held to it, so a list that shows the newest first shows them what arrives. */
	#holdRecord(): void {
		if (this.#asked) return;
		const at = this.#returned?.row ?? this.#window.first;
		const row = at > 0 && !(this.follow && this.#follow.isFollowing) ? this.source?.rowAt(at) : undefined;
		const key = row === undefined ? undefined : this.rowKey(row);
		this.#record = key === undefined ? null : { key, row, at };
	}

	/** Takes the reader to the row that holds their record now, where rows arrived before it: among the rows the source holds, or where a source newly given
	 *  states the record is. A record the list no longer holds leaves the reader at its row. */
	#keepRecord(replaced: boolean): void {
		const record = this.#record;
		if (record === null || this.source === null) return this.#holdRecord();
		const held = this.source.rowAt(record.at);
		// A row that isn't read yet, of the source the reader was reading, holds the record it held.
		if (held === undefined ? !replaced && !this.#asked : this.rowKey(held) === record.key) return;
		const at = this.#rowOfKey(record.key, record.at);
		if (at !== undefined) return this.#moveTo(at);
		if (this.#asked && !replaced) return;
		const { source } = this;
		if (source.indexOf === undefined) return this.#forget();
		this.#asked = true;
		void source.indexOf(record.row).then((stated) => {
			if (this.source !== source || this.#record !== record) return;
			if (stated === undefined) this.#forget();
			else this.#moveTo(stated);
		});
	}

	/** Lets go of a record the list no longer holds, and holds the one in its row. */
	#forget(): void {
		this.#asked = false;
		this.#holdRecord();
	}

	/** The row nearest `from` whose key is `key`, of those the source holds: a thread can show one record in two rows. */
	#rowOfKey(key: string, from: number): number | undefined {
		let nearest: number | undefined;
		for (let at = 0; at < this.#rowCount(); at++) {
			const row = this.source?.rowAt(at);
			if (row !== undefined && this.rowKey(row) === key && (nearest === undefined || Math.abs(at - from) < Math.abs(nearest - from))) nearest = at;
		}
		return nearest;
	}

	/** Takes the reader to the row their record moved to, which stands as far from the top of the view as it did. */
	#moveTo(row: number): void {
		this.#asked = false;
		this.#returned = { at: ROW_PLACE.START, from: this.#held?.from ?? 0, ...this.#returned, row };
		if (this.#record !== null) this.#record = { ...this.#record, at: row };
		this.#showReturned();
	}

	/** Whether the window shows `place`'s row where it is to stand: as its first row, or as its last. */
	#stands({ row, at }: TPlace): boolean {
		const { first, visible } = this.#window;
		return at === ROW_PLACE.END ? first + visible - 1 === this.#lastShown(row) : first === row;
	}

	protected override scrolledPart(): TScrolledPart {
		return {
			at: () => (this.follow && this.#follow.isFollowing ? undefined : this.#returned?.at === ROW_PLACE.START ? this.#returned.row : this.#window.first),
			put: (row) => this.#returnTo(row, ROW_PLACE.START),
		};
	}

	#returnTo(row: number, at: TRowPlace): void {
		if (this.follow) this.#follow.setAtBottom(false);
		this.#asked = false;
		this.#returned = { row, at, from: 0 };
		this.#holdRecord();
		this.#showReturned();
	}

	/** The reader moves, so the rows are no longer shown from the row they returned to. */
	#readerMoves = (): void => {
		this.#returned = null;
		if (this.#asked) this.#forget();
		this.#readerInputAt = Date.now();
	};

	/** The key that names the first row or the last, pressed on the rows themselves, takes the reader to that row. An item a row holds reads the keys pressed on
	 *  it. A following column that reaches its last row follows again. */
	// C-DECISION: the column makes the move Home and End name in place of the browser, whose animated scroll stops where a row it passes is measured.
	#onKey = (e: KeyboardEvent): void => {
		this.#readerMoves();
		const at = EDGE_KEYS[e.key];
		if (at === undefined || e.target !== this.#virt.value || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
		e.preventDefault();
		this.#pressedAway = false;
		this.#returnTo(at === ROW_PLACE.END ? Math.max(0, this.#rowCount() - 1) : 0, at);
	};

	/** Shows the row the reader was taken to where it is to stand, once the source holds it. */
	#showReturned(): void {
		if (this.#place === null) return;
		this.#passes = 0;
		if (this.#window.visible > 0) void this.updateComplete.then(() => this.#rowsTakenIn());
	}

	/** Scroll so `index` is at the top of the viewport. For a jump-to from another view (a framed row a reader clicked). */
	scrollToIndex(index: number, position: TRowPlace = ROW_PLACE.START): void {
		this.#returned = null;
		this.#scrollToRow(index, position);
	}

	#scrollToRow(index: number, position: TRowPlace): void {
		// Held to the rows there are: requested one past the end, the virtualizer reaches for an element that was never
		// rendered and throws inside its own scrollIntoView.
		const rows = this.#rowCount();
		if (rows === 0) return;
		this.#virt.value?.scrollToIndex(Math.max(0, Math.min(index, rows - 1)), position);
	}

	/** The follow kit's jump-to-live-edge for this virtualized scroller: put the last row at the bottom of the viewport.
	 *  Always the virtualizer's own scrollToIndex, never a raw scrollTop (which conflicts with its scroll management). The
	 *  target is convergeTarget's two-gait choice, re-driven by #onVisibility until the window caches the last row. Returns
	 *  whether the virtualizer holds the target. The target comes from the source's count, and the virtualizer takes in
	 *  that count on its own update, so it ignores a target past the rows it holds, and #onRange issues the jump again. */
	#scrollToEnd(): boolean {
		const n = this.#rowCount();
		if (n === 0) return true;
		const el = this.#virt.value;
		const target = convergeTarget(this.#window, n);
		if (!el?.element(target)) return false;
		el.scrollToIndex(target, ROW_PLACE.END);
		return true;
	}

	/** The virtualizer took in rows, which it reports as a changed range. They are taken in once this element's update
	 *  settles, as #showWindow defers its jumps, and again once the virtualizer has laid them out: a jump issued before the
	 *  virtualizer places a row it took in lands short of that row, and the virtualizer doesn't report the window again. A
	 *  virtualizer that leaves the document rejects its layout as VIRTUALIZER_LEFT, and the window doesn't take its rows. */
	#onRange = (): void => {
		void this.updateComplete.then(() => this.#rowsTakenIn());
		void this.#virt.value?.layoutComplete?.then(
			() => this.#rowsTakenIn(),
			(reason: unknown) => {
				if (reason !== VIRTUALIZER_LEFT) throw reason;
			},
		);
	};

	/** Adds the rows the virtualizer took to the window. A row after the last row shown that doesn't take room doesn't change
	 *  what the virtualizer shows, so the virtualizer doesn't report the window again, and the window adds the row here. A following
	 *  window short of the last row jumps again, within the bound `converged` keeps, and the follow kit issues again a jump
	 *  that targeted a row the virtualizer didn't hold. */
	#rowsTakenIn(): void {
		const { first, visible } = this.#window;
		const last = first + visible - 1;
		const short = this.follow && this.#follow.isFollowing && last < this.#rowCount() - 1;
		if (visible > 0 && (short || this.#place !== null || this.#lastShown(last) > last)) this.#showWindow(first, last);
		this.#follow.rowsArrived();
	}

	/** The last row a window whose last visible row is `last` shows: that row, and each row after it that doesn't take room. */
	#lastShown(last: number): number {
		return lastShownRow(last, this.#rowCount(), (i) => this.source?.rowSize?.(i));
	}

	/** The placeholder items array of length `count`, memoized so scrolling a million-row column never rebuilds it; the
	 *  virtualizer reads only the visible indices, so a sparse array of that length is small. */
	#itemsFor(count: number): unknown[] {
		if (count !== this.#itemCount) {
			// Fill with a defined sentinel, not holes: lit-virtualizer's element(i)/scrollToIndex treats an `undefined` item
			// as a non-existent index and refuses to scroll there, so a rail drag or marker jump to an off-screen row would
			// silently no-op. The row data itself always comes from the source (rowAt), never this array; this is only the
			// length-carrying placeholder. Rebuilt only on a count change (the same work as the source's own update).
			this.#items = count > 0 ? new Array(count).fill(0) : [];
			this.#itemCount = count;
		}
		return this.#items;
	}

	/** Set while the reader has pressed a row or the rail to a moment of their choosing, so arriving at the last row does not
	 *  read as "scrolled back to the live edge" and quietly resume the tail. Cleared by a scroll, or by going live. */
	#pressedAway = false;

	#onVisibility = (e: VisibilityChangedEvent): void => this.#showWindow(e.first, e.last);

	/** Shows the window from its first visible row to its last, `last` before `first` where the viewport is empty. */
	#showWindow(first: number, last: number): void {
		this.#window = visibleWindow(first, last < first ? last : this.#lastShown(last));
		if (this.follow && this.#follow.isFollowing) this.#returned = null; // the live edge is where the reader is
		const place = this.#place;
		// Deferred, never called from inside this notification: the virtualizer is mid-update here and the row being
		// requested may not have an element yet, which throws inside its own scrollIntoView. The follow kit waits for the
		// update to settle for the same reason, and this waits with it.
		if (place !== null && !this.#stands(place) && this.#passes++ < MAX_CONVERGE)
			void this.updateComplete.then(() => {
				if (this.#place === place) this.#scrollToRow(place.row, place.at);
			});
		this.#holdRecord();
		if (this.source && last >= first) void this.source.ensureRange(first, last + 1);
		const count = this.#rowCount();
		const short = Math.max(0, count - (this.#window.first + this.#window.visible));
		if (short !== this.#lastWindowShort) {
			this.#lastWindowShort = short;
			recordViewBlip(this, VIEW_WINDOW_BLIP, short, { first: this.#window.first, visible: this.#window.visible, count, following: this.follow && this.#follow.isFollowing });
		}
		this.dispatchEvent(
			new CustomEvent<WindowChangedDetail>(WINDOW_CHANGED, { detail: { first: this.#window.first, visible: this.#window.visible, total: count }, bubbles: true, composed: true }),
		);
		if (this.follow && count > 0) {
			// The last row inside the reported window is the live edge: the reader is at it, or scrolled back to it, and the follow's
			// own scroll lands here too, which keeps the follow engaged. Short of it while following, including the first report of
			// a view that opened parked at the top, the jump is issued again: each pass measured further down, so the next lands
			// closer, within the bound `converged` keeps.
			const atEnd = this.#window.first + this.#window.visible >= count && !this.#pressedAway;
			if (atEnd || this.#follow.isFollowing) {
				const next = converged(this.#convergence, count, atEnd);
				this.#convergence = next.convergence;
				if (atEnd) this.#follow.setAtBottom(true);
				else if (next.jump) void this.updateComplete.then(() => this.#follow.stick());
			}
		}
		this.requestUpdate(); // reposition the rail thumb and glyphs
		this.#scheduleMeasure();
	}

	/** The viewport's share of the column, for the rail's thumb: rows here can differ in height (a run document caches both
	 *  a line of prose and a screenshot), so the scroller's own pixels are what "how much is on screen" means.
	 *
	 *  Measured on a frame of its own, never inside the virtualizer's range event: reading scrollHeight there forces layout
	 *  in the middle of the virtualizer's own measuring. */
	#scheduleMeasure(): void {
		if (this.#measureQueued) return;
		this.#measureQueued = true;
		requestAnimationFrame(() => {
			this.#measureQueued = false;
			const scroller = this.#virt.value;
			if (!scroller) return;
			this.#keepPlace();
			const { total, window } = railTotalAndWindow(scroller);
			// Quantised: the virtualizer revises its total-height estimate continuously while a reader scrolls, and a
			// revision too small to move the thumb a whole pixel must not re-render the rail (the thumb would twitch).
			const fraction = viewportShare(window.visible, total);
			// Every raw movement records, before quantisation determines whether the thumb redraws: the revisions
			// quantisation absorbs are where a jitter hides. `rendered` marks the ones that reached the screen.
			const raw = total > 0 ? window.visible / total : undefined;
			if (raw !== undefined && raw !== this.#lastRawFraction) {
				this.#lastRawFraction = raw;
				recordViewBlip(this, VIEW_THUMB_BLIP, raw, { visible: window.visible, total, rendered: fraction !== this.#viewportFraction });
			}
			if (fraction === this.#viewportFraction) return;
			this.#viewportFraction = fraction;
			this.requestUpdate();
		});
	}

	// Real reader input is the one reliable pause signal: scroll events and the virtualizer's pin state both misreport the
	// follow's own motion (estimate corrections) as a reader scrolling away.
	/** Return to the live edge and tail it, whatever the reader had picked. The one way the tail is re-engaged after a
	 *  press, since a press is meant to stay where it was put. */
	goLive(): void {
		this.#pressedAway = false;
		this.#returned = null;
		if (this.follow) {
			this.#follow.setAtBottom(true);
		}
		const rows = this.#rowCount();
		if (rows > 0) this.scrollToIndex(rows - 1, ROW_PLACE.END);
	}

	#onUserScroll = (): void => {
		this.#readerMoves();
		this.#pressedAway = false; // scrolling is moving through the log again, so the tail may resume as it always did
		if (this.follow) this.#follow.setAtBottom(false);
	};

	/** The reader picks a row, by a press on it or on the rail, and the follow pauses: the convergence otherwise jumps a window
	 *  short of the last row back to the bottom. The follow stays paused where the row picked is the last one, so a later press
	 *  isn't undone by a jump back to the live edge. A scroll or a request to go live resumes it. */
	#readerPicks(): void {
		this.#readerMoves();
		if (this.follow) this.#follow.setAtBottom(false);
		this.#pressedAway = true;
	}

	/** A press on a row picks it, as a press on the rail picks the row it names (#onScrollTo). A row that arrives while the
	 *  press is down then doesn't move the pressed row from under the pointer, which would end the press on another row and
	 *  lose its click. */
	#onPress = (e: Event): void => {
		if (this.#virt.value?.contains(e.target as Node)) this.#readerPicks();
	};

	#onScrollTo = (e: Event): void => {
		this.#readerPicks();
		const index = (e as CustomEvent<{ index: number }>).detail.index;
		// A source whose rows are a window of something longer states the rail: a press names a place in the whole of it,
		// which the source serves (a source reads around the moment that place names, and every view of it
		// follows). Scrolling this column to a row of the window it holds would leave a reader where they were.
		const rail = this.source?.rail;
		if (rail) {
			rail.goTo(index);
			return;
		}
		// The strip doesn't show rows to scroll, so the rail moves the window itself. That is what makes the strip a
		// control rather than a picture: the reader drags it to a place in actuality, and expanding puts the rows there.
		if (this.spine) {
			// The rail reports which ROW; a window cannot start past the last one, so what the strip shows is clamped even
			// though what the reader picked is not. The rows of that window are requested as they would be by scrolling,
			// so a source that pages actuality in caches what the strip points at when the column is opened there.
			const count = this.#rowCount();
			const last = Math.max(0, count - this.#window.visible);
			this.#window = { first: Math.min(index, last), visible: this.#window.visible };
			if (this.source && count > 0) void this.source.ensureRange(this.#window.first, Math.min(count, this.#window.first + Math.max(1, this.#window.visible)));
			this.dispatchEvent(
				new CustomEvent<WindowChangedDetail>(WINDOW_CHANGED, { detail: { first: this.#window.first, visible: this.#window.visible, total: count }, bubbles: true, composed: true }),
			);
			this.requestUpdate();
			return;
		}
		this.#virt.value?.scrollToIndex(index, ROW_PLACE.START);
	};

	/** The window the rail shows. A following column that has never shown rows (opened as a strip) hasn't reported a window, and
	 *  reporting row 0 would draw it at the top of a run it is following: it is at the live edge, its last row. */
	#railWindow(total: number): TWindow {
		if (this.#window.visible === 0 && total > 0 && this.follow && this.#follow.isFollowing) return { first: total - 1, visible: 1 };
		return this.#window;
	}

	/** The marks last placed on the source's rail, and the marks from which they were placed. The scrollbar clusters its markers
	 *  and holds that clustering while the array it was given is the same one, so placing them again for a render that
	 *  didn't move a mark would make it sort every mark on every scrolled frame. */
	#placed: { of: TScrollMarker[]; on: TScrollMarker[]; marks: TScrollMarker[] } | null = null;

	/** How many rows the source holds. A column without a source holds zero. */
	#rowCount(): number {
		return this.source === null ? 0 : this.source.count();
	}

	/** What the rail is drawn over: the places the source's rail has, else the rows this column holds. */
	#rail(total: number): { total: number; window: TWindow; markers: TScrollMarker[] } {
		const rail = this.source?.rail;
		const own = this.source === null ? [] : this.source.markers();
		if (!rail) return { total, window: this.#railWindow(total), markers: own };
		const shown = this.#railWindow(total);
		const first = rail.placeOf(shown.first);
		const last = rail.placeOf(Math.max(shown.first, shown.first + shown.visible - 1));
		const runs = rail.marks();
		if (this.#placed?.of !== own || this.#placed.on !== runs) {
			// A row's mark is placed where actuality has that row, so what this column holds is marked in actuality's own places.
			this.#placed = { of: own, on: runs, marks: [...runs, ...own.map((mark) => ({ ...mark, index: rail.placeOf(mark.index) }))] };
		}
		return { total: rail.places, window: { first, visible: Math.max(1, last - first + 1) }, markers: this.#placed.marks };
	}

	/** The names of the rows drawn so far in one drawing of the window, which the virtualizer asks for in the rows' order, and the last of them. */
	#named: { keys: Set<string>; last: number } = { keys: new Set(), last: -1 };

	/** The key of the row at `at`: what names its record, or its place where the row isn't read, isn't named, or shows a record the window drew
	 *  already, since two rows of one key would be drawn as one. */
	#keyFunction = (_: unknown, at: number): string | number => {
		if (at !== this.#named.last + 1) this.#named.keys = new Set();
		this.#named.last = at;
		const row = this.source?.rowAt(at);
		const key = row === undefined ? undefined : this.rowKey(row);
		if (key === undefined || this.#named.keys.has(key)) return at;
		this.#named.keys.add(key);
		return key;
	};

	render(): TemplateResult {
		const total = this.#rowCount();
		const drawn = this.#rail(total);
		const rail = html`<shu-scrollbar ${this.rowsRole === undefined ? nothing : decorative()} .total=${drawn.total} .window=${drawn.window} .viewportFraction=${this.#viewportFraction} .markers=${drawn.markers} .cursor=${this.cursor}></shu-scrollbar>`;
		// Serving as a column's spine: the strip has room for the rail alone. The rows are not rendered, and
		// the rail caches the same window over the same source, so collapsing does not move the reader.
		if (this.spine) return html`<div class="spine-rail">${rail}</div>`;
		// The scroller takes the keyboard's focus, so a reader without a pointer scrolls the column with the arrow keys.
		return html`
			<lit-virtualizer
				${ref(this.#virt)}
				scroller
				tabindex="0"
				${this.rowsRole === undefined ? nothing : tablePart(this.rowsRole)}
				.layout=${this.#layout}
				.items=${this.#itemsFor(total)}
				.keyFunction=${this.#keyFunction}
				.renderItem=${(_: unknown, i: number) => this.renderRow(i, this.source?.rowAt(i))}
				@visibilityChanged=${this.#onVisibility}
				@rangeChanged=${this.#onRange}
			></lit-virtualizer>
			${rail}`;
	}
}

defineElement(SHU_TAG.VIRTUAL_COLUMN, ShuVirtualColumn);

/** The attribute each row a virtual column's host draws carries: the row's index among every row of its source. */
export const ROW_INDEX_ATTRIBUTE = "data-row";

/** The drawn row `key` moves the reader on the row `from` to, among `total` rows of `column`: a row outside the drawn window is
 *  drawn first, so the keys walk every row of a long source. `drawn` returns the rows the host draws, each with its index. */
export async function rowAfterKey(column: ShuVirtualColumn, drawn: () => readonly HTMLElement[], total: number, from: HTMLElement, key: string): Promise<HTMLElement | undefined> {
	const index = Number(from.getAttribute(ROW_INDEX_ATTRIBUTE));
	const at = Number.isNaN(index) ? undefined : indexAfterKey(index, total, key);
	if (at === undefined) return undefined;
	const rowAt = (): HTMLElement | undefined => drawn().find((row) => Number(row.getAttribute(ROW_INDEX_ATTRIBUTE)) === at);
	if (rowAt() === undefined) {
		column.scrollToIndex(at, at > index ? ROW_PLACE.END : ROW_PLACE.START);
		await column.updateComplete;
	}
	return rowAt();
}
