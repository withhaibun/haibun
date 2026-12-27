import { describe, expect, it } from "vitest";
import {
	buildFlatMapProjection,
	collectGeoJsonPolygons,
	collectGeoJsonRings,
	collectGeoJsonSegments,
	DEFAULT_FLAT_MAP,
	flatMapOf,
	pickFlatMapShape,
	projectFlatMap,
} from "./spatial-projection.js";
import { EQUAL_EARTH, MAP_PROJECTIONS, MERCATOR } from "../domains/projections.js";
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

	it("draws each projection of the world as wide as the others, and leaves out what it doesn't reach", () => {
		const maps = Object.fromEntries(MAP_PROJECTIONS.map((projection) => [projection, flatMapOf(projection)]));
		expect(MAP_PROJECTIONS.map((projection) => Math.round(maps[projection]?.height ?? Number.NaN))).toEqual([180, 175, 360]);
		for (const map of Object.values(maps)) {
			expect(projectFlatMap(0, 180, map)?.x).toBeCloseTo(180, 6);
			expect(projectFlatMap(map.maxLatitude, 0, map)?.y).toBeCloseTo(map.height / 2, 6);
		}
		expect(projectFlatMap(88, 0, maps[MERCATOR]), "Mercator draws the pole at no finite place").toBeUndefined();
		const areaOf = (latitude: number, map = maps[EQUAL_EARTH]): number => {
			const [south, north, east] = [projectFlatMap(latitude, 0, map), projectFlatMap(latitude + 0.1, 0, map), projectFlatMap(latitude, 0.1, map)];
			return (((north?.y ?? Number.NaN) - (south?.y ?? Number.NaN)) * (east?.x ?? Number.NaN)) / Math.cos(((latitude + 0.05) * Math.PI) / 180);
		};
		expect(areaOf(60) / areaOf(0), "Equal Earth draws equal areas equal").toBeCloseTo(1, 2);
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

	it("hits no region beyond the outline of the world in any projection", () => {
		const world = [
			{
				id: "band",
				geojson: {
					type: "Polygon" as const,
					coordinates: [
						[
							[-180, 60],
							[-180, 89],
							[-60, 89],
							[60, 89],
							[180, 89],
							[180, 60],
							[60, 60],
							[-60, 60],
							[-180, 60],
						],
					],
				},
			},
		];
		for (const projection of MAP_PROJECTIONS) {
			const map = flatMapOf(projection);
			const edge = projectFlatMap(75, 179, map);
			if (edge === undefined) throw new Error("expected a projected point");
			expect(pickFlatMapShape(edge.x, edge.y, world, map), projection).toBe("band");
			expect(pickFlatMapShape(edge.x + 5, edge.y, world, map), `east of ${projection}`).toBeUndefined();
			expect(pickFlatMapShape(0, map.height / 2 + 5, world, map), `north of ${projection}`).toBeUndefined();
		}
	});
});
