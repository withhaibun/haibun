import { describe, it, expect } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import {
	thumbHeightPx,
	thumbTopPx,
	firstAtPointer,
	markerTopPx,
	clusterMarkers,
	pressTarget,
	indexAtMarkerPx,
	railPosition,
	viewportShare,
	MARK_SNAP_PX,
	MARK_INSET_PX,
	RAIL_POSITION_MAX,
	type TScrollMarker,
	converged,
	MAX_CONVERGE,
} from "./rail.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

const RAIL = 400;
/** A representative thumb height: geometry below takes it as a pixel input, whatever produced it. */
const THUMB = 40;

describe("thumb size and position", () => {
	it("sizes the thumb to the share of the column on screen", () => {
		expect(thumbHeightPx(25 / 100, RAIL)).toBe(100); // a quarter of 400
	});

	it("never shrinks below the minimum, so it stays grabbable at millions of rows", () => {
		expect(thumbHeightPx(40 / 5_000_000, RAIL)).toBe(16); // rounds to 0 → clamped to minThumbPx
	});

	it("puts the thumb at the top at offset 0 and the bottom at the last window", () => {
		expect(thumbTopPx(1000, { first: 0, visible: 50 }, RAIL, THUMB)).toBe(0);
		const heightPx = THUMB;
		expect(thumbTopPx(1000, { first: 950, visible: 50 }, RAIL, heightPx)).toBe(RAIL - heightPx);
	});

	it("degrades to a full-height thumb when everything fits", () => {
		expect(thumbHeightPx(10 / 10, RAIL)).toBe(RAIL);
	});

	it("places a mark by the rows and the rail alone, never by how much happens to be on screen", () => {
		// A mark shows a row's position in actuality. The thumb shows how much of actuality is on screen: a different measure,
		// and once it was allowed into this computation a viewport holding a third of a short log squeezed every mark into the
		// middle third of the rail and left its ends dead. Both ends stay reachable whatever the thumb is doing.
		const total = 300;
		expect(markerTopPx(0, total, RAIL)).toBeLessThan(MARK_INSET_PX + 1);
		expect(markerTopPx(total - 1, total, RAIL), "the last row reaches the foot of the rail").toBeGreaterThan(RAIL - MARK_INSET_PX - 1);
		expect(thumbTopPx(total, { first: 0, visible: 30 }, RAIL, 40), "while the thumb keeps its own scale").toBe(0);
	});
});

describe("the thumb's size across a scroll", () => {
	// A column of a screen of prose and a screen of screenshots: the share is the scroller's own pixels, so how many rows a
	// screen holds doesn't size the thumb.
	const SCREEN = 600;
	const COLUMN = 7_300;

	it("is the viewport's share of the column's pixels, whatever rows are on screen", () => {
		expect(viewportShare(SCREEN, COLUMN)).toBeCloseTo(SCREEN / COLUMN, 2);
	});

	it("holds while the column's estimated height is revised by less than a step, so the thumb doesn't resize as a reader scrolls", () => {
		expect(viewportShare(SCREEN, COLUMN + 4)).toBe(viewportShare(SCREEN, COLUMN));
	});

	it("follows a revision large enough to move the thumb", () => {
		expect(viewportShare(SCREEN, COLUMN * 2)).not.toBe(viewportShare(SCREEN, COLUMN));
	});

	it("is undefined for an empty column, whose thumb fills the rail", () => {
		expect(viewportShare(SCREEN, 0)).toBeUndefined();
	});
});

describe("the position the rail states to assistive technology", () => {
	it("is 0 at the first window and the maximum only where the window holds the last row", () => {
		expect(railPosition(231, { first: 0, visible: 20 })).toBe(0);
		expect(railPosition(231, { first: 210, visible: 20 })).toBeLessThan(RAIL_POSITION_MAX);
		expect(railPosition(231, { first: 211, visible: 20 })).toBe(RAIL_POSITION_MAX);
	});

	it("is 0 where every row is in the window", () => {
		expect(railPosition(10, { first: 0, visible: 20 })).toBe(0);
	});
});

describe("firstAtPointer is the inverse of thumb positioning", () => {
	it("maps the rail top to the first window and the rail bottom to the last", () => {
		expect(firstAtPointer(1000, 50, 0, RAIL, THUMB)).toBe(0);
		expect(firstAtPointer(1000, 50, RAIL, RAIL, THUMB)).toBe(950); // total - visible
	});

	it("round-trips a mid drag back to a thumb near the pointer", () => {
		const total = 1_000_000;
		const visible = 30;
		const first = firstAtPointer(total, visible, RAIL / 2, RAIL, THUMB);
		const heightPx = THUMB;
		const topPx = thumbTopPx(total, { first, visible }, RAIL, heightPx);
		expect(Math.abs(topPx + heightPx / 2 - RAIL / 2)).toBeLessThanOrEqual(heightPx);
	});

	it("clamps a pointer past the ends to a valid window", () => {
		expect(firstAtPointer(1000, 50, -50, RAIL, THUMB)).toBe(0);
		expect(firstAtPointer(1000, 50, RAIL + 50, RAIL, THUMB)).toBe(950);
	});
});

describe("markerTopPx (spread, inset into the thumb's reach)", () => {
	it("spreads marks across the whole rail: the first at its head, the last at its foot", () => {
		// Inset only by half a glyph, so the end marks are drawn whole rather than clipped, not by half the thumb, which
		// would hand the ends of the rail to whatever the viewport happens to be showing.
		const total = 1000;
		expect(markerTopPx(0, total, RAIL)).toBe(MARK_INSET_PX);
		expect(markerTopPx(total - 1, total, RAIL)).toBe(RAIL - MARK_INSET_PX);
	});
	it("does not pile the last rows at the bottom: distinct tail indices map to distinct, increasing pixels (the bug the windowed scale caused)", () => {
		const total = 200; // a small total where a fat thumb once made the windowed scale clamp the tail
		const a = markerTopPx(190, total, RAIL);
		const b = markerTopPx(195, total, RAIL);
		const c = markerTopPx(199, total, RAIL);
		expect(a).toBeLessThan(b);
		expect(b).toBeLessThan(c);
	});
	it("keeps every mark within the rail, monotonic non-decreasing, even in a million-row column", () => {
		const total = 5_000_000;
		let prev = -1;
		for (let i = 0; i < total; i += 50_000) {
			const px = markerTopPx(i, total, RAIL);
			expect(px).toBeGreaterThanOrEqual(prev);
			expect(px).toBeLessThanOrEqual(RAIL);
			prev = px;
		}
	});
});

describe("clusterMarkers", () => {
	const mk = (index: number, id: string): TScrollMarker => ({ index, id, symbol: SHU_SYMBOLS.annotation, color: "#000" });

	it("merges annotations that fall within a few pixels into one mark carrying a count", () => {
		// three rows adjacent in a huge column collapse to one pixel slot
		const markers = [mk(10, "a"), mk(11, "b"), mk(12, "c"), mk(900_000, "d")];
		const clustered = clusterMarkers(markers, 1_000_000, RAIL);
		expect(clustered).toHaveLength(2);
		expect(itemAt(clustered, 0).count).toBe(3);
		expect(itemAt(clustered, 1).count).toBe(1);
	});

	it("keeps well-separated annotations distinct", () => {
		const clustered = clusterMarkers([mk(0, "a"), mk(500, "b"), mk(999, "c")], 1000, RAIL);
		expect(clustered.map((c) => c.count)).toEqual([1, 1, 1]);
	});
});

describe("hardening (adversarial review)", () => {
	it("firstAtPointer is monotonic and reaches both ends across the whole rail at millions", () => {
		const total = 5_000_000;
		const visible = 30;
		expect(firstAtPointer(total, visible, 0, RAIL, THUMB)).toBe(0);
		expect(firstAtPointer(total, visible, RAIL, RAIL, THUMB)).toBe(total - visible);
		let prev = -1;
		for (let px = 0; px <= RAIL; px++) {
			const f = firstAtPointer(total, visible, px, RAIL, THUMB);
			expect(f).toBeGreaterThanOrEqual(0);
			expect(f).toBeLessThanOrEqual(total - visible);
			expect(f).toBeGreaterThanOrEqual(prev); // never steps backwards
			prev = f;
		}
	});

	it("a merged cluster keeps the topmost marker's identity and the total count, from unsorted input", () => {
		const markers: TScrollMarker[] = [
			{ index: 12, id: "c", symbol: SYMBOLS.failed, color: "#f00" },
			{ index: 10, id: "a", symbol: SHU_SYMBOLS.annotation, color: "#00f" },
			{ index: 11, id: "b", symbol: SYMBOLS.warn, color: "#fa0" },
		];
		const clustered = clusterMarkers(markers, 1_000_000, RAIL);
		expect(clustered).toHaveLength(1);
		expect(itemAt(clustered, 0).count).toBe(3);
		expect(itemAt(clustered, 0).id).toBe("a"); // the topmost (lowest index)
		expect(itemAt(clustered, 0).symbol).toBe(SHU_SYMBOLS.annotation);
	});

	it("degenerate guards: empty column, zero-height rail, single-row set", () => {
		expect(thumbTopPx(0, { first: 0, visible: 0 }, RAIL, RAIL)).toBe(0);
		expect(thumbHeightPx(10 / 100, 0)).toBe(0); // zero-height rail
		expect(thumbTopPx(100, { first: 0, visible: 10 }, 0, 0)).toBe(0);
		expect(firstAtPointer(0, 0, 200, RAIL, THUMB)).toBe(0);
		expect(markerTopPx(5, 1, RAIL)).toBeLessThanOrEqual(RAIL); // single-row column: it doesn't crash, and stays on the rail
	});
});

describe("what a press on the rail means", () => {
	// Every result is a ROW, on the scale at which the marks are drawn, so a press means the same row whether or not a mark
	// happens to be drawn there, and so that a press can select every row. The rail's other scale spans the WINDOWS there
	// are, whose last `visible` rows don't begin a window, and that is what made the bottom of a strip unpickable.
	const RAIL = 200;
	const THUMB = 20;
	const at = (index: number) => markerTopPx(index, 100, RAIL);

	it("means the mark, when the press lands on one", () => {
		expect(pressTarget(at(40), [{ index: 40, topPx: at(40) }], 100, RAIL)).toBe(40);
	});

	it("means the row at that height when a mark isn't there, on the same scale the mark would have been", () => {
		expect(pressTarget(at(40), [], 100, RAIL), "a mark there or not, the press means the same row").toBe(40);
	});

	it("reaches the last row, which doesn't begin a window and the scrolling scale therefore cannot point at", () => {
		expect(pressTarget(at(99), [], 100, RAIL)).toBe(99);
		expect(firstAtPointer(100, 41, at(99), RAIL, THUMB), "where scrolling stops, 41 rows short").toBe(59);
	});

	it("spreads the rail over every row rather than flattening its ends", () => {
		const picked = [0.05, 0.25, 0.5, 0.75, 0.95].map((f) => pressTarget(f * RAIL, [], 100, RAIL));
		expect(new Set(picked).size, "five heights, five different rows").toBe(5);
		expect(itemAt(picked, 0)).toBeLessThan(itemAt(picked, 4));
	});

	it("still means the mark just inside the reach, and the row pressed just outside it", () => {
		const marks = [{ index: 40, topPx: at(40) }];
		expect(pressTarget(at(40) + MARK_SNAP_PX, marks, 100, RAIL), "within reach").toBe(40);
		const beyond = at(40) + MARK_SNAP_PX + 1;
		expect(pressTarget(beyond, marks, 100, RAIL), "past it, the row pressed").toBe(indexAtMarkerPx(beyond, 100, RAIL));
	});

	it("means the nearer mark when two are within reach", () => {
		const marks = [
			{ index: 40, topPx: at(40) },
			{ index: 43, topPx: at(40) + 5 },
		];
		expect(pressTarget(at(40) + 4, marks, 100, RAIL)).toBe(43);
	});

	it("holds at the ends rather than running past them", () => {
		expect(indexAtMarkerPx(-50, 100, RAIL), "above the rail is the first row").toBe(0);
		expect(indexAtMarkerPx(RAIL + 50, 100, RAIL), "below it is the last").toBe(99);
	});

	it("gives the head and foot of the rail to the start and end of actuality, whatever is drawn there", () => {
		// A mark is placed at each end of the rail now. If it took these presses, the first and last rows could be reached
		// only when a mark didn't happen to be drawn near them: the ends going missing again, by another route.
		const marks = [
			{ index: 7, topPx: markerTopPx(7, 100, RAIL) },
			{ index: 92, topPx: markerTopPx(92, 100, RAIL) },
		];
		expect(pressTarget(0, marks, 100, RAIL), "the very head is the first row").toBe(0);
		expect(pressTarget(RAIL, marks, 100, RAIL), "the very foot is the last").toBe(99);
		expect(pressTarget(markerTopPx(7, 100, RAIL) + 3, marks, 100, RAIL), "and inside the rail a mark is still taken").toBe(7);
	});
});

describe("a following view's convergence on its last row", () => {
	it("jumps again while short of the last row, up to its passes for a row count, and again for a new count", () => {
		let state = { rows: -1, passes: 0 };
		for (let pass = 1; pass <= MAX_CONVERGE; pass++) {
			const next = converged(state, 10, false);
			expect(next.jump, `pass ${pass}`).toBe(true);
			state = next.convergence;
		}
		expect(converged(state, 10, false).jump, "a row it can't reach stops the jumps").toBe(false);
		expect(converged(state, 11, false).jump, "a new row to reach jumps again").toBe(true);
	});

	it("jumps again for a row that grows after the last row showed, moving it out of view at the same count", () => {
		let state = { rows: -1, passes: 0 };
		for (let pass = 1; pass <= MAX_CONVERGE; pass++) state = converged(state, 10, false).convergence;
		const shown = converged(state, 10, true);
		expect(shown.jump).toBe(false);
		expect(converged(shown.convergence, 10, false).jump).toBe(true);
	});
});
