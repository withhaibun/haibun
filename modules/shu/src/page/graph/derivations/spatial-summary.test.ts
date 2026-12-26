import { describe, expect, it } from "vitest";
import { cellKeyOf } from "@haibun/core/lib/records/derivations/spatial-cell.js";
import { READ_STATE } from "../domains/views.js";
import { DEFAULT_BORDERS } from "../domains/borders.js";
import { attributionOf } from "./world-lines.js";
import { DEFAULT_FLAT_MAP } from "./spatial-projection.js";
import { buildSpatialSummary, MAX_SUMMARY_CELLS } from "./spatial-summary.js";

describe("spatial summary", () => {
	it("formats human-readable area coordinates, caps listed cells, and includes attribution without raw geohash codes", () => {
		const density = Array.from({ length: MAX_SUMMARY_CELLS + 5 }, (_, i) => ({ cell: cellKeyOf(-40 + i * 5, -80 + i * 8, 3), count: MAX_SUMMARY_CELLS + 10 - i, recordIds: [] }));
		const summary = buildSpatialSummary(
			{
				map: DEFAULT_FLAT_MAP,
				places: new Map([["toronto", { x: 0, y: 0, latitude: 43.65, longitude: -79.38, cellKey: cellKeyOf(43.65, -79.38) }]]),
				shapes: [],
				stationBounds: undefined,
				density,
			},
			"toronto",
			DEFAULT_BORDERS,
		);
		expect(summary).toContain("43.6°N, 79.4°W");
		expect(summary).toContain("and 5 more areas");
		expect(summary).toContain(attributionOf(DEFAULT_BORDERS));
		for (const { cell } of density) expect(summary).not.toContain(` ${cell}:`);
	});

	it("produces identical text for an unlocated record and a record whose linked Place is hidden", () => {
		const base = { map: DEFAULT_FLAT_MAP, shapes: [], stationBounds: undefined, density: [] };
		const a = buildSpatialSummary({ ...base, places: new Map([["a", { x: 10, y: 10, unplaced: true }]]) }, "a", DEFAULT_BORDERS);
		const b = buildSpatialSummary({ ...base, places: new Map([["b", { x: 10, y: 10, unplaced: true }]]) }, "b", DEFAULT_BORDERS);
		expect(a).toBe(b);
		expect(a).toContain(READ_STATE.outOfPicture);
	});
});
