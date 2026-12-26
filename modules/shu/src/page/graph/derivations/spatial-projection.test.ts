import { describe, expect, it } from "vitest";
import {
	buildFlatMapProjection,
	collectGeoJsonPolygons,
	collectGeoJsonRings,
	collectGeoJsonSegments,
	DEFAULT_FLAT_MAP,
	flatMapGraticuleSegments,
	pickFlatMapShape,
	projectFlatMap,
} from "./spatial-projection.js";
import { coastline } from "./world-lines.js";
import { parseGeoBoxGeometry, parseWktGeometry } from "./spatial-geometry.js";

describe("d3-geo flat map projections", () => {
	it("projects origin, east/west, and north/south symmetrically in equirectangular mode", () => {
		expect(projectFlatMap(0, 0)).toEqual({ x: 0, y: 0 });
		const toronto = projectFlatMap(43.6532, -79.3832);
		const paris = projectFlatMap(48.8566, 2.3522);
		expect(toronto?.x).toBeLessThan(0);
		expect(toronto?.y).toBeGreaterThan(0);
		expect(paris?.x).toBeGreaterThan(0);
		expect(paris?.y).toBeGreaterThan(toronto?.y ?? 0);
		expect(projectFlatMap(91, 0)).toBeUndefined();
		expect(projectFlatMap(0, 181)).toBeUndefined();
	});

	it("projects the coastline and graticule via d3-geo with finite XYZ segments", () => {
		const borders = collectGeoJsonSegments(coastline(), buildFlatMapProjection());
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

	it("hits a region for a world point inside a box, misses outside its north edge, and prefers the smallest containing region", () => {
		const box = parseGeoBoxGeometry("40 -100 50 40");
		const country = parseGeoBoxGeometry("30 -10 60 20");
		const city = parseGeoBoxGeometry("48 1 49.5 3.5");
		if (box === undefined || country === undefined || city === undefined) throw new Error("expected valid box geometry");
		const shapes = [{ id: "atlantic-box", geojson: box.geojson }];
		const inside = projectFlatMap(45, -30, DEFAULT_FLAT_MAP);
		const outside = projectFlatMap(55, -30, DEFAULT_FLAT_MAP);
		if (inside === undefined || outside === undefined) throw new Error("expected projected points");
		expect(pickFlatMapShape(inside.x, inside.y, shapes, DEFAULT_FLAT_MAP)).toBe("atlantic-box");
		expect(pickFlatMapShape(outside.x, outside.y, shapes, DEFAULT_FLAT_MAP)).toBeUndefined();

		const paris = projectFlatMap(48.85, 2.35, DEFAULT_FLAT_MAP);
		if (paris === undefined) throw new Error("expected projected point");
		expect(
			pickFlatMapShape(
				paris.x,
				paris.y,
				[
					{ id: "country", geojson: country.geojson },
					{ id: "city", geojson: city.geojson },
				],
				DEFAULT_FLAT_MAP,
			),
		).toBe("city");
	});

	it("pairs polygon holes with their enclosing outer ring instead of emitting separate filled shapes", () => {
		const donut = parseWktGeometry("POLYGON((0 0, 40 0, 40 40, 0 40, 0 0),(10 10, 30 10, 30 30, 10 30, 10 10))");
		if (donut === undefined) throw new Error("expected valid donut polygon");
		const polygons = collectGeoJsonPolygons(donut.geojson, buildFlatMapProjection(DEFAULT_FLAT_MAP));
		expect(polygons).toHaveLength(1);
		expect(polygons[0]?.holes).toHaveLength(1);
	});
});
