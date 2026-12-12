/**
 * <shu-scrollbar>: the custom vertical scroll rail for a virtualized column: a thumb sized to the viewport's share of the column, a
 * position glyph at each end (first visible row ordinal, total), and marker glyphs on the rail for significant rows
 * anywhere in the full data set (annotations, failed steps, feature boundaries) so a reader sees them across the whole
 * column and can jump to one even when it is far outside the rendered window. It is the only usable scroll affordance in
 * immersive WebXR (native scrollbars are not composited there) and can show position inside a fetched set of millions,
 * which a native scrollbar cannot. Geometry is the pure, tested scrollbar-model; this element is the DOM wiring.
 *
 * It doesn't scroll the column itself: it emits `scroll-to-index` and the column (which owns the virtualizer) scrolls. Input is
 * unified through Pointer Events so mouse, touch, and pen behave identically on every device.
 */
import { scrollbarPart } from "./accessible-attributes.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { RAIL_EDGE_TITLE, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { SHU_METADATA_CSS, shuBaseStyles } from "./styles.js";
import { startPointerDrag } from "./pointer-drag.js";
import { formatCount, readerZone } from "../derivations/time-format.js";
import {
	thumbHeightPx,
	thumbTopPx,
	firstAtPointer,
	clusterMarkers,
	markerTopPx,
	pressTarget,
	railPosition,
	RAIL_POSITION_MAX,
	type TScrollMarker,
	type TWindow,
} from "../derivations/rail.js";

/** Emitted (bubbling, composed) with `{ index }` when the reader drags the thumb, clicks the rail, wheels, or clicks a
 *  marker: the column should scroll so `index` is the first visible row. */
export const SCROLL_TO_INDEX = "scroll-to-index";

/** How the reader asked. A press or a drag on the rail is someone saying where they want to be; a wheel over it is
 *  reading, the same as wheeling the rows. A view that acts on more than scrolling, moving the shared time cursor,
 *  for example: cares which, and would otherwise drag every other view along with a scroll gesture. */
export type TSeekBy = "press" | "wheel";
/** A press on one of the rail's position glyphs: the top one requests the START of actuality, the bottom one its live
 *  END: beyond what the rail's rows hold, which a host that pages its data serves by loading to that edge. */
export type TSeekEdge = "start" | "end";

export class ShuScrollbar extends ShuElement<typeof EmptyStateSchema> {
	constructor() {
		super(EmptyStateSchema);
	}

	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	@property({ attribute: false }) accessor total = 0;
	@property({ attribute: false }) accessor window: TWindow = { first: 0, visible: 0 };
	@property({ attribute: false }) accessor markers: TScrollMarker[] = [];
	/** The viewport's share of the column (0..1), measured by the host; unset falls back to the visible row share. */
	@property({ attribute: false }) accessor viewportFraction: number | undefined;
	/** Show the position glyphs (first-visible ordinal / total). A row-list column shows them; a rail over continuous prose,
	 *  where the numbers would read as raw pixels, sets this false and keeps only the marks and the thumb. */
	@property({ type: Boolean }) accessor showPosition = true;

	/** The position of the shared time cursor, as an absolute index, or -1 where a cursor isn't set. The thumb shows what is on
	 *  screen; this shows which moment every view is showing. They are different things and are drawn differently: the
	 *  thumb fills the track, the cursor is a mark down its left edge. */
	@property({ attribute: false }) accessor cursor = -1;

	static styles = [
		shuBaseStyles,
		// The rail takes the WHOLE width of the control, because that is the target at which a reader aims: a 14px track requires
		// a precision a reader shouldn't need, least of all in a collapsed column where this is the only control there is. What is
		// drawn stays narrow, the track below is the visible band, while every pixel across is live.
		// The in-view thumb needs clear contrast against the rail track so the reader sees where they are at a glance.
		// Above the marks, so a press on the thumb is a drag: the marks come after it in the DOM and would otherwise take it,
		// which on a densely marked rail means the thumb can barely be grabbed at all. Translucent so the marks it covers still
		// show through: they are the rows on screen, and the reader should still see what is among them.
		// A LINE ACROSS the rail, not a block on it. Everything else here is a block: the thumb is a bar down the track, every
		// event is a chip on it, so a cursor drawn as one more block reads as one more of them however it is coloured. Crossing
		// the rail is a shape the other marks don't use, which is what makes it findable at a glance down a dense rail, and it is
		// drawn above the marks so a chip can never hide it. The caret at the left end gives the line a definite anchor, and the
		// shadow keeps both readable where they cross a bright chip.
		css`
			:host { display: flex; flex-direction: column; align-items: center; width: var(--shu-scrollbar-w); flex-shrink: 0; touch-action: none; }
			.pos { ${unsafeCSS(SHU_METADATA_CSS)} padding: var(--shu-space-1) 0; line-height: 1; font-weight: 500; font-variant-numeric: tabular-nums; cursor: pointer; min-height: 1em; }
			.pos-bottom { margin-top: auto; }
			.rail { position: relative; flex: 1; width: 100%; cursor: pointer; }
			.track {
				position: absolute; top: 0; bottom: 0; left: 50%; transform: translateX(-50%);
				width: var(--shu-rail-track-w); background: var(--shu-bg-input); border-radius: var(--shu-radius); pointer-events: none;
			}
			.thumb {
				position: absolute; left: 50%; transform: translateX(-50%); width: var(--shu-rail-track-w);
				background: var(--shu-fg-muted); min-height: 16px; border-radius: var(--shu-radius); cursor: grab;
				z-index: 2; opacity: 0.6;
			}
			.thumb:hover { background: var(--shu-fg); opacity: 0.8; }
			.thumb:active { cursor: grabbing; }
			.cursor {
				position: absolute; left: 0; right: 0;
				height: 0; transform: translateY(-50%); pointer-events: none; z-index: 3;
				border-top: 2px solid var(--shu-fg); filter: drop-shadow(0 1px 0 var(--shu-bg)) drop-shadow(0 -1px 0 var(--shu-bg));
			}
			.cursor::before {
				content: ""; position: absolute; left: 0; top: -6px;
				border: 5px solid transparent; border-left-color: var(--shu-fg); border-right-width: 0;
			}
			.marker { position: absolute; left: 50%; transform: translate(-50%, -50%); font-size: var(--shu-font-md); line-height: 1;  opacity: 0.85; z-index: 1; }
			.marker:hover { opacity: 1; }
			.marker sub { font-size: 0.6em; opacity: 0.8; }
		`,
	];

	#railPx = 0;
	#ro: ResizeObserver | null = null;

	protected override onConnected(): void {
		if (typeof ResizeObserver === "undefined") return; // a non-DOM host (a unit-test env) doesn't resize; the rail still works, just without resize-driven repaint
		// Rail height drives every position; re-render when it changes (split pane resize, orientation) instead of reading
		// layout during render.
		this.#ro = new ResizeObserver(() => {
			const rail = this.#rail();
			const h = rail?.clientHeight ?? 0;
			if (h !== this.#railPx) {
				this.#railPx = h;
				this.requestUpdate();
			}
		});
		if (this.#rail()) this.#ro.observe(this.#rail() as Element);
	}

	protected override onDisconnected(): void {
		this.#ro?.disconnect();
		this.#ro = null;
		this.#stopDrag?.(); // a rail closed mid-drag would otherwise keep reading the pointer
		this.#stopDrag = null;
	}

	protected updated(): void {
		const rail = this.#rail();
		if (rail && this.#ro) this.#ro.observe(rail); // observe once the rail exists (idempotent)
	}

	#rail(): HTMLElement | null {
		return this.shadowRoot?.querySelector(".rail") ?? null;
	}

	/** An empty column doesn't have rows to scroll, so its thumb fills the rail rather than shrinking to the minimum. */
	#fraction(): number {
		return this.viewportFraction ?? (this.total > 0 ? this.window.visible / this.total : 1);
	}

	/** This element's thumb height, from the one model definition: the rail geometry and the pointer mapping share it. */
	#thumbPx(railPx: number): number {
		return thumbHeightPx(this.#fraction(), railPx);
	}

	render(): TemplateResult {
		const railPx = this.#railPx;
		const heightPx = this.#thumbPx(railPx);
		const topPx = thumbTopPx(this.total, this.window, railPx, heightPx);
		const marks = this.#marks(railPx);
		return html`
			<span class="pos pos-top" data-concern=${SHU_CONCERNS["scrollbar-pos-top"]} title=${RAIL_EDGE_TITLE.start} @click=${() => this.#emit(0, "press", "start")}>${this.showPosition && this.total ? formatCount(this.window.first + 1, readerZone().locale) : "⤒"}</span>
			<div class="rail" data-concern=${SHU_CONCERNS["scrollbar-rail"]} ${scrollbarPart(RAIL_POSITION_MAX, railPosition(this.total, this.window))} @pointerdown=${this.#onRailDown} @wheel=${this.#onWheel}>
				<div class="track"></div>
				${
					// A thumb shows how much of the column is on screen. A collapsed column doesn't show rows, and before the first
					// window is reported the size isn't set; in both cases a thumb would state a size the column hasn't reported, and in a
					// strip a large one covers the marks a reader is trying to press. It appears when a viewport
					// determines its size.
					this.window.visible > 0 && !this.columnCollapsed
						? html`<div class="thumb" data-concern=${SHU_CONCERNS["scrollbar-thumb"]} style=${`top:${topPx}px;height:${heightPx}px`} @pointerdown=${this.#onThumbDown}></div>`
						: nothing
				}
				${
					this.cursor < 0
						? nothing
						: html`<span class="cursor" data-concern=${SHU_CONCERNS["scrollbar-cursor"]} title="the moment being shown"
								style=${`top:${markerTopPx(this.cursor, this.total, railPx)}px`}></span>`
				}
				${marks.map(
					(m) =>
						html`<span class="marker" style=${`top:${m.topPx}px;color:${m.color}`} title=${m.label ?? m.id} data-concern=${SHU_CONCERNS["scrollbar-marker"]}
							>${m.icon}${m.count > 1 ? html`<sub>${m.count}</sub>` : ""}</span
						>`,
				)}
			</div>
			<span class="pos pos-bottom" data-concern=${SHU_CONCERNS["scrollbar-pos-bottom"]} title=${RAIL_EDGE_TITLE.end} @click=${() => this.#emit(Math.max(0, this.total - 1), "press", "end")}>${this.showPosition && this.total ? formatCount(this.total, readerZone().locale) : "⤓"}</span>
		`;
	}

	/** Emit which row the reader picked. A ROW, not a window start: the last `visible` rows don't begin a window, and clamping
	 *  here would make them unpickable, which is a scroller's limit, not a reader's. What to show is the scroller's to
	 *  work out from this. */
	#emit(index: number, by: TSeekBy, edge?: TSeekEdge): void {
		const row = Math.max(0, Math.min(index, Math.max(0, this.total - 1)));
		this.dispatchEvent(new CustomEvent(SCROLL_TO_INDEX, { detail: { index: row, by, ...(edge ? { edge } : {}) }, bubbles: true, composed: true }));
	}

	/**
	 * The row a pointer at `clientY` means. `snapToMarks` is what separates the two ways of pointing: a press on the
	 * rail may mean the mark it landed on, while a thumb drag is only a position: a drag that snapped to
	 * marks would stick to them as it passed.
	 */
	#pointerToIndex(clientY: number, snapToMarks = false): number {
		const rect = this.#rail()?.getBoundingClientRect();
		if (!rect) return this.window.first;
		const heightPx = this.#thumbPx(rect.height);
		// A drag takes the window scale: the thumb has to stay under the pointer that is dragging it. A press takes the
		// row scale, through pressTarget, so a press can select every row.
		const at = clientY - rect.top;
		if (!snapToMarks) return firstAtPointer(this.total, this.window.visible, at, rect.height, heightPx);
		return pressTarget(at, this.#marks(rect.height), this.total, rect.height);
	}

	/** Seek to the row at the vertical pointer position `clientY`, as a press on the rail or on its column's edge does. */
	seekAt(clientY: number): void {
		this.#emit(this.#pointerToIndex(clientY, true), "press");
	}

	/** The marks as drawn, held so a render and a press cannot cluster the same marks twice: the clustering maps and
	 *  sorts every marker, a long run supplies thousands, and the rail re-renders whenever the cursor moves. Keyed on the
	 *  marker array ITSELF, not its length: a host that re-derives its marks hands over a new array, while a filter that
	 *  swapped which rows are marked without changing how many would slip past a count. */
	#clustered: { of: TScrollMarker[]; key: string; marks: Array<TScrollMarker & { topPx: number; count: number }> } | null = null;

	#marks(railPx: number): Array<TScrollMarker & { topPx: number; count: number }> {
		const key = `${this.total}:${railPx}`;
		if (this.#clustered?.of !== this.markers || this.#clustered.key !== key) {
			this.#clustered = { of: this.markers, key, marks: clusterMarkers(this.markers, this.total, railPx) };
		}
		return this.#clustered.marks;
	}

	#dragId: number | null = null;
	/** The thumb drag in flight, so a rail that goes away mid-drag takes it with it. */
	#stopDrag: (() => void) | null = null;

	#onRailDown = (e: PointerEvent): void => {
		if (this.#dragId !== null) return; // a thumb drag is in flight
		e.preventDefault(); // a drag along the rail scrolls, and selects none of the page's text
		this.seekAt(e.clientY);
	};

	#onThumbDown = (e: PointerEvent): void => {
		if (this.#dragId !== null) return; // a drag is already in flight; a second finger must not hijack it (mirrors #onRailDown)
		e.stopPropagation();
		e.preventDefault(); // a drag of the thumb scrolls, and selects none of the page's text
		this.#dragId = e.pointerId;
		// A press that never moves is a click, and a click on the rail seeks to the place it landed: the same as pressing the
		// track beside the thumb. Without this, a press that the pointer never moves doesn't scroll the column, which is
		// what a tap is on a touch screen and what a click is on anything the thumb happens to be covering.
		const pressedAt = e.clientY;
		let carried = false;
		this.#stopDrag = startPointerDrag(e, {
			onMove: (ev) => {
				carried = true;
				this.#emit(this.#pointerToIndex(ev.clientY), "press");
			},
			onEnd: () => {
				// A click means the row at that height: the same as a click anywhere else on the rail. Only the DRAG above
				// uses the window scale, and only because a thumb has to stay under the pointer dragging it. Reading a
				// click that way put every press inside the thumb at the thumb's own top row, which is most of the rail
				// once a viewport holds a good share of the log, and covers exactly the later moments.
				if (!carried) this.#emit(this.#pointerToIndex(pressedAt, true), "press");
				this.#stopDrag = null;
				this.#dragId = null;
			},
		});
	};

	#onWheel = (e: WheelEvent): void => {
		e.preventDefault();
		const step = Math.sign(e.deltaY) * Math.max(1, Math.round(this.window.visible * 0.5));
		this.#emit(this.window.first + step, "wheel");
	};
}

defineElement(SHU_TAG.SCROLLBAR, ShuScrollbar);
