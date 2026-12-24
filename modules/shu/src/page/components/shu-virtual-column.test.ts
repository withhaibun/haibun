// @vitest-environment jsdom
/**
 * The column renders rows by index and draws a rail beside them. Where the source states a rail of its own, the column
 * draws that rail and hands a press back to the source: a window of a longer set is not the whole of it.
 */
import { mounted } from "../../test/setup.js";
import { describe, it, expect } from "vitest";
import { html } from "lit";
import type { WindowedSource } from "../derivations/windowed-source.js";
import type { ShuVirtualColumn } from "./shu-virtual-column.js";
import "./shu-virtual-column.js";
import { SCROLL_TO_INDEX } from "./shu-scrollbar.js";
import { SHU_TAG } from "../../domains/elements.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

describe("a column whose rows are a window of something longer", () => {
	it("draws the rail the source states, and requests from the source where a press lands", async () => {
		const asked: number[] = [];
		const rows = Array.from({ length: 5 }, (_, i) => ({ id: i }));
		const source: WindowedSource<{ id: number }> & { rail: NonNullable<WindowedSource<unknown>["rail"]> } = {
			count: () => rows.length,
			rowAt: (i) => rows[i],
			ensureRange: async () => undefined,
			subscribe: () => () => undefined,
			markers: () => [{ index: 1, id: "held", color: "#000", symbol: SYMBOLS.passed }],
			rail: {
				places: 100,
				placeOf: (index) => index * 10,
				marks: () => [{ index: 90, id: "long ago", color: "#f00", symbol: SYMBOLS.failed }],
				goTo: (place) => asked.push(place),
			},
		};
		const column = document.createElement(SHU_TAG.VIRTUAL_COLUMN) as ShuVirtualColumn;
		column.source = source as unknown as WindowedSource<unknown>;
		column.renderRow = (i: number) => html`<div>${i}</div>`;
		// The rail is what a column shows as a strip, from which a reader reads a long run.
		column.spine = true;
		await mounted(column);
		const rail = column.querySelector(SHU_TAG.SCROLLBAR) as (HTMLElement & { total: number; markers: Array<{ index: number; id: string }> }) | null;
		expect(rail?.total, "the rail has the places the source states, not the rows this column holds").toBe(100);
		expect(rail?.markers.map((m) => m.id).sort(), "what actuality marks and what this column holds, in actuality's places").toEqual(["held", "long ago"]);
		expect(rail?.markers.find((m) => m.id === "held")?.index, "the held row is placed where actuality has it").toBe(10);
		column.dispatchEvent(new CustomEvent(SCROLL_TO_INDEX, { detail: { index: 42 }, bubbles: true, composed: true }));
		expect(asked, "the source serves the press").toEqual([42]);
	});
});
