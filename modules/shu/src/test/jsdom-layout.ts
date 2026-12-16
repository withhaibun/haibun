/**
 * jsdom doesn't lay out, and doesn't ship the layout interfaces a component or a library it mounts calls: ResizeObserver
 * (the text annotator observes its container), a Range's client rects (the annotator paints highlights from them), and an
 * element's scrollBy and media queries (shu reveals an element within its document according to the reader's motion preference).
 * jsdom doesn't lay out an element, so these don't observe a change or measure geometry. What depends on real layout is covered
 * in a browser.
 */
import { vi } from "vitest";

const REDRAW_TIMERS = ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] as const;

/**
 * Holds the text annotator's redraws on a clock the test runs. The annotator draws from a timer and then an animation frame, and its
 * destroy() doesn't cancel them, so a redraw left on the real clock runs after the test's document is gone and fails there. `advancing`
 * moves the clock with real time, for a test that waits on what a redraw shows.
 */
export function holdAnnotatorRedraws({ advancing = false } = {}): void {
	vi.useFakeTimers({ toFake: [...REDRAW_TIMERS], shouldAdvanceTime: advancing });
}

/** Runs the redraws a removed body left pending, some behind a promise, while the document they draw in exists, then restores the clock. */
export async function runAnnotatorRedraws(): Promise<void> {
	await vi.runAllTimersAsync();
	vi.useRealTimers();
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

/** Provide the layout interfaces jsdom lacks. An environment that has them keeps its own. */
export function provideLayout(): void {
	installTestMediaQueries();
	(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= StubResizeObserver;
	// jsdom's prototypes lack the layout methods their declarations state, so each is read as one it may lack.
	const range: Partial<Range> = Range.prototype;
	const element: Partial<Element> = Element.prototype;
	range.getClientRects ??= () => [] as unknown as DOMRectList;
	range.getBoundingClientRect ??= () => new DOMRect();
	element.scrollBy ??= () => undefined;
}

/** Provides media queries without assigning a viewport or motion preference. A test can install a matching query first. */
export function installTestMediaQueries(): void {
	const w = globalThis as { matchMedia?: (q: string) => unknown };
	if (w.matchMedia) return;
	w.matchMedia = (media: string) => ({
		media,
		matches: false,
		onchange: null,
		addEventListener: () => undefined,
		removeEventListener: () => undefined,
		addListener: () => undefined,
		removeListener: () => undefined,
		dispatchEvent: () => false,
	});
}
