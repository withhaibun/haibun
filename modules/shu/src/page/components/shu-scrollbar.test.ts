// @vitest-environment jsdom
/**
 * shu-scrollbar interaction that does not need layout: the emit clamp (a marker or wheel can never over-scroll past the
 * last window), wheel paging, and event routing (a marker press seeks once, not also the rail). Thumb/rail drag needs
 * getBoundingClientRect and pointer capture, so it is covered in the browser e2e.
 */
import { mounted } from "../../test/setup.js";
import { describe, it, expect } from "vitest";
import { ShuScrollbar, SCROLL_TO_INDEX } from "./shu-scrollbar.js";
import { markerTopPx, type TScrollMarker, type TWindow } from "../derivations/rail.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TAG } from "../../domains/elements.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

async function mount(total: number, window: TWindow, markers: TScrollMarker[] = []): Promise<{ el: ShuScrollbar; seeks: number[] }> {
	const el = document.createElement(SHU_TAG.SCROLLBAR) as ShuScrollbar;
	el.total = total;
	el.window = window;
	el.markers = markers;
	const seeks: number[] = [];
	el.addEventListener(SCROLL_TO_INDEX, (e) => seeks.push((e as CustomEvent<{ index: number }>).detail.index));
	await mounted(el);
	return { el, seeks };
}

const pointerdown = (target: Element, clientY = 0): void => {
	target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerId: 1, clientY }));
};

/** jsdom doesn't lay out elements, so a rail measures 0 and every press maps to row 0. State its box, and the press path, which
 *  is all geometry, can be driven here rather than only in a browser. */
function railBox(el: ShuScrollbar, top: number, height: number): void {
	const rail = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-rail"]));
	if (!rail) throw new Error("the scrollbar didn't render a rail to measure");
	Object.defineProperty(rail, "getBoundingClientRect", { configurable: true, value: () => ({ top, height, bottom: top + height, left: 0, right: 32, width: 32, x: 0, y: top }) });
}

describe("shu-scrollbar interaction", () => {
	it("a press on a marker past the last window returns that row, which doesn't begin a window", async () => {
		const RAIL = 200;
		const { el, seeks } = await mount(1000, { first: 990, visible: 20 }, [{ index: 999, id: "z", symbol: SHU_SYMBOLS.annotation, color: "#000" }]);
		railBox(el, 0, RAIL);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-marker"])), "the mark is drawn").toBeTruthy();
		// Pressed at that mark's position on a rail of this height. The mark does not take the press itself: the rail does,
		// and returns which ROW was picked. Row 999 doesn't begin a window (the last starts at 980), and returning 980 instead would
		// mean that a press could never select the last twenty rows.
		const at = markerTopPx(999, 1000, RAIL);
		pointerdown(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-rail"])) as Element, at);
		expect(seeks).toEqual([999]);
	});

	it("never returns a row the log does not have", async () => {
		const RAIL = 200;
		const { el, seeks } = await mount(1000, { first: 0, visible: 20 });
		railBox(el, 0, RAIL);
		const rail = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-rail"])) as Element;
		pointerdown(rail, RAIL + 500); // far below the rail's foot
		pointerdown(rail, -500); // and far above its head
		expect(seeks, "held to the rows there are").toEqual([999, 0]);
	});

	it("showPosition=false hides the ordinal/total readout but keeps the marks", async () => {
		const el = await mounted(document.createElement(SHU_TAG.SCROLLBAR) as ShuScrollbar, {
			total: 1000,
			window: { first: 100, visible: 20 },
			markers: [{ index: 500, id: "m", symbol: SHU_SYMBOLS.annotation, color: "#000" }],
			showPosition: false,
		});
		// Without the numbers the glyphs still read as what they are: presses to the start and the end of actuality.
		expect((el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-pos-top"]))?.textContent ?? "").trim()).toBe("⤒");
		expect((el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-pos-bottom"]))?.textContent ?? "").trim()).toBe("⤓");
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-marker"]))).toBeTruthy(); // marks stay
	});

	it("a wheel notch pages half a window each way", async () => {
		const { el, seeks } = await mount(1000, { first: 100, visible: 20 }, []);
		const rail = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-rail"])) as HTMLElement;
		rail.dispatchEvent(Object.assign(new Event("wheel", { bubbles: true }), { deltaY: 1 }));
		rail.dispatchEvent(Object.assign(new Event("wheel", { bubbles: true }), { deltaY: -1 }));
		expect(seeks).toEqual([110, 90]);
	});

	it("a negative wheel past the top clamps to zero", async () => {
		const { el, seeks } = await mount(1000, { first: 5, visible: 20 }, []);
		const rail = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-rail"])) as HTMLElement;
		rail.dispatchEvent(Object.assign(new Event("wheel", { bubbles: true }), { deltaY: -1 }));
		expect(seeks).toEqual([0]); // 5 - 10 clamps to 0
	});

	it("pressing a marker seeks exactly once: the rail seek is not also invoked (stopPropagation)", async () => {
		const { el, seeks } = await mount(1000, { first: 0, visible: 20 }, [{ index: 500, id: "m", symbol: SHU_SYMBOLS.annotation, color: "#000" }]);
		const marker = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-marker"])) as Element;
		pointerdown(marker);
		expect(seeks).toHaveLength(1);
	});
});

describe("showing which moment is being shown", () => {
	// The thumb shows what is ON SCREEN; the cursor shows WHEN. They are different values, so the rail draws them
	// with different marks, and the cursor is drawn on the same scale as the event marks, so it lines up with the mark
	// at its position rather than being a few pixels off it.
	const cursorEl = (el: ShuScrollbar) => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-cursor"])) as HTMLElement | null;

	it("doesn't show a cursor when a moment isn't pinned, since every view is then showing now", async () => {
		const { el } = await mount(100, { first: 0, visible: 10 });
		expect(cursorEl(el)).toBeNull();
	});

	it("marks the moment once one is pinned", async () => {
		const { el } = await mount(100, { first: 0, visible: 10 });
		el.cursor = 50;
		await el.updateComplete;
		expect(cursorEl(el)).toBeTruthy();
	});

	it("takes it away again when the moment is released", async () => {
		const { el } = await mount(100, { first: 0, visible: 10 });
		el.cursor = 50;
		await el.updateComplete;
		el.cursor = -1;
		await el.updateComplete;
		expect(cursorEl(el), "back to showing now, so the rail doesn't have a moment to mark").toBeNull();
	});

	// WHERE it lands needs a laid-out rail, which this environment doesn't have: every position would read 0 and the
	// assertion would pass whatever the code did. It is drawn by markerTopPx, the same call and the same arguments the
	// event marks use, so it is on their scale by construction, see scrollbar-model's own tests for that geometry.
});

describe("before anything has reported what is on screen", () => {
	// A thumb measures a viewport. Before a viewport is reported the height clamps to its minimum and is placed at the top,
	// which reads as "you are at the start, looking at very little": a claim about the reader made before anything knows
	// it, and the grey box that used to appear on load until the first window arrived.
	const thumb = (el: ShuScrollbar) => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-thumb"]));

	it("doesn't draw a thumb", async () => {
		const { el } = await mount(500, { first: 0, visible: 0 });
		expect(thumb(el)).toBeNull();
	});

	it("draws one as soon as a window is reported", async () => {
		const { el } = await mount(500, { first: 0, visible: 0 });
		el.window = { first: 0, visible: 40 };
		await el.updateComplete;
		expect(thumb(el)).toBeTruthy();
	});

	it("still marks the events, which the rail holds whether or not a row is on screen", async () => {
		const marks: TScrollMarker[] = [{ index: 10, id: "m", symbol: SYMBOLS.failed, color: "#fff" }];
		const { el } = await mount(500, { first: 0, visible: 0 }, marks);
		expect(el.shadowRoot?.querySelectorAll(targetSelector(SHU_TARGETS["scrollbar-marker"])).length).toBe(1);
	});
});

describe("aiming at the rail", () => {
	// The whole width of the control is the target: a 14px track requires a precision that a reader shouldn't need, least of all
	// in a collapsed column where the rail is the only control there is. The widths themselves are CSS, which this
	// environment does not apply to a shadow root, so they are checked in the browser; what is structural is that the
	// drawn band is its OWN element, so the target can be widened without widening what is drawn.
	it("takes a press on the target and seeks from it", async () => {
		const { el, seeks } = await mount(100, { first: 0, visible: 10 });
		const rail = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-rail"])) as HTMLElement | null;
		if (!rail) throw new Error("the scrollbar didn't render a rail");
		pointerdown(rail);
		expect(seeks.length).toBe(1);
	});

	it("draws the track as its own element, separate from the target that takes the press", async () => {
		const { el } = await mount(100, { first: 0, visible: 10 });
		const rail = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-rail"]));
		const track = el.shadowRoot?.querySelector(".track");
		expect(track, "the visible band").toBeTruthy();
		expect(track?.parentElement, "drawn inside the target, not instead of it").toBe(rail);
	});
});

describe("a press on the thumb that never moves", () => {
	// A press the pointer never carries anywhere is a click, and a click seeks to the place it landed. That is a tap on a
	// touch screen, and it is what a click on anything the thumb happens to be covering has to do: the thumb is drawn above
	// the marks, so without this a click on a covered mark doesn't seek.
	const press = (el: ShuScrollbar) => {
		const thumb = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scrollbar-thumb"]));
		if (!thumb) throw new Error("the scrollbar didn't render a thumb to press");
		thumb.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerId: 1, clientY: 40 }));
	};
	const release = () => document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientY: 40 }));

	it("seeks to where it landed", async () => {
		const { el, seeks } = await mount(100, { first: 0, visible: 10 });
		press(el);
		expect(seeks, "the thumb doesn't seek yet: a press alone might still become a drag").toEqual([]);
		release();
		expect(seeks.length, "released without moving, so it was a click").toBe(1);
	});

	it("does not seek again when the press was carried, since the drag already did", async () => {
		const { el, seeks } = await mount(100, { first: 0, visible: 10 });
		press(el);
		document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientY: 90 }));
		const during = seeks.length;
		expect(during, "the move seeks").toBeGreaterThan(0);
		release();
		expect(seeks.length, "and the release doesn't add a seek on top of it").toBe(during);
	});
});

describe("the position glyphs are presses to actuality's edges", () => {
	// The rail's rows are what a view holds; the top glyph requests the START of actuality and the bottom one its live
	// END, beyond what is held, which a host that pages its data serves by loading to that edge.
	it("pressing the top glyph seeks row 0 and names the start; the bottom glyph the last row and the end", async () => {
		const el = document.createElement(SHU_TAG.SCROLLBAR) as ShuScrollbar;
		el.total = 100;
		el.window = { first: 40, visible: 10 };
		const seeks: Array<{ index: number; edge?: string }> = [];
		el.addEventListener(SCROLL_TO_INDEX, (e) => seeks.push((e as CustomEvent<{ index: number; edge?: string }>).detail));
		await mounted(el);
		const root = el.shadowRoot as ShadowRoot;
		(root.querySelector(targetSelector(SHU_TARGETS["scrollbar-pos-top"])) as HTMLElement).click();
		(root.querySelector(targetSelector(SHU_TARGETS["scrollbar-pos-bottom"])) as HTMLElement).click();
		expect(seeks).toEqual([
			{ index: 0, by: "press", edge: "start" },
			{ index: 99, by: "press", edge: "end" },
		]);
	});
});
