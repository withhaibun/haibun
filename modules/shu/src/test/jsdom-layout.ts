/**
 * jsdom doesn't lay out, and doesn't ship the layout interfaces a component or a library it mounts calls: ResizeObserver
 * (the text annotator observes its container), a Range's client rects (the annotator paints highlights from them), an
 * element's scrollBy and media queries (shu reveals an element within its document according to the reader's motion preference),
 * and popovers. `page-setup.ts` provides them to each test file that runs in a window. jsdom doesn't lay out an element, so these don't observe a change or measure geometry, and a virtual column draws
 * each of its rows, as in a viewport that holds them all. What depends on real layout is covered in a browser.
 */
import { LitVirtualizer } from "@lit-labs/virtualizer/LitVirtualizer.js";
import { VisibilityChangedEvent } from "@lit-labs/virtualizer/events.js";
import { html } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { afterEach, beforeEach, vi } from "vitest";

const REDRAW_TIMERS = ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] as const;

/**
 * Holds the text annotator's redraws on a clock each test of the suite runs. The annotator draws from a timer and then an animation frame, and its
 * destroy() doesn't cancel them, so a redraw left on the real clock runs after the test's document is gone and fails there. After each test the views
 * are removed and the redraws they left, some behind a promise, run while their document exists. `advancing` moves the clock with real time, for a
 * suite that waits on what a redraw shows.
 */
export function holdAnnotatorRedraws({ advancing = false } = {}): void {
	beforeEach(() => void vi.useFakeTimers({ toFake: [...REDRAW_TIMERS], shouldAdvanceTime: advancing }));
	afterEach(async () => {
		document.body.replaceChildren();
		await vi.runAllTimersAsync();
		vi.useRealTimers();
	});
}

class StubResizeObserver {
	observe(): void {
		/* an element doesn't resize in jsdom */
	}
	unobserve(): void {
		/* an element doesn't resize in jsdom */
	}
	disconnect(): void {
		/* an element doesn't resize in jsdom */
	}
}

/** Provides the layout interfaces jsdom lacks. */
export function provideLayout(): void {
	Object.assign(globalThis, { ResizeObserver: StubResizeObserver, matchMedia: unmatchedMedia });
	LitVirtualizer.prototype.render = drawEveryRow;
	// jsdom's prototypes lack the layout methods their declarations state, so each is read as one it may lack.
	const range: Partial<Range> = Range.prototype;
	range.getClientRects ??= () => [] as unknown as DOMRectList;
	range.getBoundingClientRect ??= () => new DOMRect();
	const element: Partial<Element> = Element.prototype;
	element.scrollBy ??= () => undefined;
	providePopovers();
}

/** The popovers shown. */
const shownPopovers = new WeakSet<Element>();
const POPOVER_OPEN = ":popover-open";

/** Provides the calls that show and hide a popover, and the selector that reads which are shown. */
function providePopovers(): void {
	const element = HTMLElement.prototype;
	const { matches } = element;
	element.showPopover = function (this: HTMLElement) {
		shownPopovers.add(this);
	};
	element.hidePopover = function (this: HTMLElement) {
		shownPopovers.delete(this);
	};
	element.matches = function (this: HTMLElement, selector: string) {
		return selector === POPOVER_OPEN ? shownPopovers.has(this) : matches.call(this, selector);
	} as Element["matches"];
}

/** The items each virtualizer last drew. */
const drawnItems = new WeakMap<LitVirtualizer, unknown[]>();

/** Draws each item of a virtualizer in the document, by its key as the virtualizer draws its window, and reports them as shown where they changed, as its layout reports the rows in its
 *  viewport. A virtualizer a test removed draws nothing, so an update still queued then doesn't read a page that has ended. */
function drawEveryRow(this: LitVirtualizer) {
	const { items, keyFunction, renderItem } = this;
	if (!this.isConnected) return html``;
	if (items.length > 0 && drawnItems.get(this) !== items)
		queueMicrotask(() => void (this.isConnected && this.dispatchEvent(new VisibilityChangedEvent({ first: 0, last: items.length - 1 }))));
	drawnItems.set(this, items);
	return html`${repeat(items, keyFunction, renderItem)}`;
}

/** A media query that states neither a viewport nor a motion preference, so none matches. */
const unmatchedMedia = (media: string): MediaQueryList => ({
	media,
	matches: false,
	onchange: null,
	addEventListener: () => undefined,
	removeEventListener: () => undefined,
	addListener: () => undefined,
	removeListener: () => undefined,
	dispatchEvent: () => false,
});
