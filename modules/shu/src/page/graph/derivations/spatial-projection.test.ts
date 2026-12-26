import { describe, expect, it } from "vitest";
import {
	buildFlatMapProjection,
	collectGeoJsonRings,
	collectGeoJsonSegments,
	DEFAULT_FLAT_MAP,
	FLAT_MAP_PROJECTION,
	flatMapBorderSegments,
	flatMapBoxToCells,
	flatMapGraticuleSegments,
	MERCATOR_MAX_LAT,
	projectFlatMap,
} from "./spatial-projection.js";

describe("d3-geo flat map projections", () => {
	it("projects origin, east/west, and north/south symmetrically in equirectangular mode", () => {
		expect(projectFlatMap(0, 0)).toEqual({ x: 0, y: 0 });
		const toronto = projectFlatMap(43.6532, -79.3832);
		const paris = projectFlatMap(48.8566, 2.3522);
		expect(toronto?.x).toBeLessThan(0);
		expect(toronto?.y).toBeGreaterThan(0);
		expect(paris?.x).toBeGreaterThan(0);
		expect(paris?.y).toBeGreaterThan(toronto?.y ?? 0);
	});

	it("returns undefined beyond MERCATOR_MAX_LAT instead of clamping near the poles", () => {
		const mercator = { ...DEFAULT_FLAT_MAP, kind: FLAT_MAP_PROJECTION.mercator };
		expect(projectFlatMap(45, 0, mercator)).toBeDefined();
		expect(projectFlatMap(MERCATOR_MAX_LAT + 0.1, 0, mercator)).toBeUndefined();
		expect(projectFlatMap(89.9, 0, mercator)).toBeUndefined();
		expect(projectFlatMap(-89.9, 0, mercator)).toBeUndefined();
		expect(projectFlatMap(91, 0)).toBeUndefined();
		expect(projectFlatMap(0, 181)).toBeUndefined();
	});

	it("projects bundled Natural Earth borders and graticule via d3-geo with finite XYZ segments", () => {
		const borders = flatMapBorderSegments();
		const graticule = flatMapGraticuleSegments();
		expect(borders.length).toBeGreaterThan(1000);
		expect(borders.length % 6).toBe(0);
		expect(graticule.length % 6).toBe(0);
		expect(Array.from(borders.slice(0, 120)).every(Number.isFinite)).toBe(true);
	});

	it("clips polygon shapes across the 180th meridian using d3-geo", () => {
		const projection = buildFlatMapProjection(DEFAULT_FLAT_MAP);
		const shape = {
			type: "Polygon" as const,
			coordinates: [
				[
					[175, -18],
					[-175, -18],
					[-175, -12],
					[175, -12],
					[175, -18],
				],
			],
		};
		const segments = collectGeoJsonSegments(shape, projection);
		const rings = collectGeoJsonRings(shape, projection);
		expect(segments.length).toBeGreaterThan(0);
		expect(rings.length).toBeGreaterThanOrEqual(1);
		// Ensure no single segment jumps across almost the entire width of the map (antimeridian tear).
		for (let i = 0; i + 5 < segments.length; i += 6) {
			const dx = Math.abs((segments[i + 3] ?? 0) - (segments[i] ?? 0));
			expect(dx).toBeLessThan(DEFAULT_FLAT_MAP.width * 0.9);
		}
	});

	it("converts antimeridian-crossing boxes into bounded cell prefixes via core", () => {
		const cells = flatMapBoxToCells({ south: -18, north: -16, west: 175, east: -175 }, { maxCells: 32 });
		expect(cells.length).toBeGreaterThan(0);
		expect(cells.length).toBeLessThanOrEqual(32);
	});
});
