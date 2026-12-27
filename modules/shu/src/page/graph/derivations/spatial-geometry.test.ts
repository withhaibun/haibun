import { describe, expect, it } from "vitest";
import { geoContains } from "d3-geo";
import { parseGeoBoxGeometry, parseWktGeometry, pointInPlanarRing } from "./spatial-geometry.js";

describe("spatial geometry parsing", () => {
	it("parses WKT POINT, LINESTRING, POLYGON (with optional CRS84 prefix) and MULTIPOLYGON into GeoJSON and centroids", () => {
		const point = parseWktGeometry("<http://www.opengis.net/def/crs/OGC/1.3/CRS84> POINT(-79.3832 43.6532)");
		expect(point).toMatchObject({ kind: "Point", centroid: { latitude: expect.closeTo(43.6532, 3), longitude: expect.closeTo(-79.3832, 3) } });

		const line = parseWktGeometry("LINESTRING(-79 43, -78 44)");
		expect(line?.kind).toBe("LineString");

		const poly = parseWktGeometry("POLYGON((-80 43, -79 43, -79 44, -80 44, -80 43))");
		expect(poly).toMatchObject({ kind: "Polygon", centroid: { latitude: expect.closeTo(43.5, 1), longitude: expect.closeTo(-79.5, 1) } });

		const autoClosed = parseWktGeometry("POLYGON((-80 43, -79 43, -79 44))");
		expect(autoClosed?.kind).toBe("Polygon");

		const multi = parseWktGeometry("MULTIPOLYGON(((-80 43, -79 43, -79 44, -80 43)), ((2 48, 3 48, 3 49, 2 48)))");
		expect(multi?.kind).toBe("MultiPolygon");
	});

	it("densifies straight lon/lat box edges so 40 -100 50 40 stays at 50°N instead of bowing to 74°N", () => {
		const box = parseGeoBoxGeometry("40 -100 50 40");
		expect(box?.kind).toBe("Polygon");
		if (box?.geojson.type === "Polygon" && "coordinates" in box.geojson) {
			const ring = (box.geojson.coordinates[0] ?? []) as [number, number][];
			expect(ring.length).toBeGreaterThan(20);
			for (const [, lat] of ring) expect(lat).toBeLessThanOrEqual(50.0001);
			for (const [, lat] of ring) expect(lat).toBeGreaterThanOrEqual(39.9999);
			expect(geoContains(box.geojson, [-30, 45])).toBe(true);
			expect(geoContains(box.geojson, [-30, 55])).toBe(false);
		}
	});

	it("orients large boxes by planar signed area so -60 -170 60 170 holds 0° and excludes 180°", () => {
		const large = parseGeoBoxGeometry("-60 -170 60 170");
		expect(large?.kind).toBe("Polygon");
		expect(large !== undefined && geoContains(large.geojson, [0, 0])).toBe(true);
		expect(large !== undefined && geoContains(large.geojson, [180, 0])).toBe(false);
	});

	it("orients each polygon of a MULTIPOLYGON independently when their input windings differ", () => {
		// First polygon CCW, second polygon CW: both must keep their own small interiors.
		const multi = parseWktGeometry("MULTIPOLYGON(((-80 43, -78 43, -78 45, -80 45, -80 43)), ((2 48, 2 50, 4 50, 4 48, 2 48)))");
		expect(multi?.kind).toBe("MultiPolygon");
		expect(multi !== undefined && geoContains(multi.geojson, [-79, 44])).toBe(true);
		expect(multi !== undefined && geoContains(multi.geojson, [3, 49])).toBe(true);
		expect(multi !== undefined && geoContains(multi.geojson, [-40, 0])).toBe(false);
	});

	it("swaps axis order for EPSG:4326 and rejects unsupported CRS prefixes", () => {
		const epsg = parseWktGeometry("<http://www.opengis.net/def/crs/EPSG/0/4326> POINT(43.65 -79.38)");
		expect(epsg).toMatchObject({ kind: "Point", centroid: { latitude: expect.closeTo(43.65, 2), longitude: expect.closeTo(-79.38, 2) } });
		const urn = parseWktGeometry("<urn:ogc:def:crs:EPSG::4326> POINT(48.86 2.35)");
		expect(urn).toMatchObject({ kind: "Point", centroid: { latitude: expect.closeTo(48.86, 2), longitude: expect.closeTo(2.35, 2) } });
		expect(parseWktGeometry("<http://www.opengis.net/def/crs/EPSG/0/3857> POINT(0 0)")).toBeUndefined();
	});

	it("parses schema:box normally and across the 180th meridian", () => {
		const box = parseGeoBoxGeometry("43.5 -79.6 43.9 -79.1");
		expect(box).toMatchObject({ kind: "Polygon", centroid: { latitude: expect.closeTo(43.7, 1), longitude: expect.closeTo(-79.35, 1) } });

		const antimeridian = parseGeoBoxGeometry("-18 175 -16 -175");
		expect(antimeridian?.kind).toBe("MultiPolygon");
		expect(antimeridian?.geojson).toMatchObject({ type: "MultiPolygon" });
	});

	it("places centroids strictly inside boxes, the northern hemisphere, donuts, and C-shaped concave polygons", () => {
		const atlantic = parseGeoBoxGeometry("40 -100 50 40");
		expect(atlantic?.centroid).toMatchObject({ latitude: expect.closeTo(45, 4), longitude: expect.closeTo(-30, 4) });

		const north = parseGeoBoxGeometry("0 -180 90 180");
		expect(north?.centroid).toMatchObject({ latitude: expect.closeTo(45, 4), longitude: expect.closeTo(0, 4) });

		const antimeridian = parseGeoBoxGeometry("-18 175 -16 -175");
		expect(antimeridian?.centroid).toMatchObject({ latitude: expect.closeTo(-17, 4), longitude: expect.closeTo(180, 4) });

		const donut = parseWktGeometry("POLYGON((0 0, 40 0, 40 40, 0 40, 0 0),(10 10, 30 10, 30 30, 10 30, 10 10))");
		if (donut?.geojson.type === "Polygon" && "coordinates" in donut.geojson) {
			const rings = donut.geojson.coordinates as [number, number][][];
			const pt: [number, number] = [donut.centroid.longitude, donut.centroid.latitude];
			expect(pointInPlanarRing(pt, rings[0] ?? [])).toBe(true);
			expect(pointInPlanarRing(pt, rings[1] ?? [])).toBe(false);
		} else {
			throw new Error("expected donut polygon");
		}

		// C-shaped concave polygon whose bounding-box midpoint (15, 15) lies in the open notch outside the polygon.
		const cShape = parseWktGeometry("POLYGON((0 0, 30 0, 30 8, 8 8, 8 22, 30 22, 30 30, 0 30, 0 0))");
		if (cShape?.geojson.type === "Polygon" && "coordinates" in cShape.geojson) {
			const rings = cShape.geojson.coordinates as [number, number][][];
			const pt: [number, number] = [cShape.centroid.longitude, cShape.centroid.latitude];
			expect(pointInPlanarRing(pt, rings[0] ?? [])).toBe(true);
		} else {
			throw new Error("expected C-shaped polygon");
		}

		// Detailed concave polygon (200+ vertices) whose area centroid falls outside its spine.
		const segs = 100;
		const outer: string[] = [];
		for (let i = 0; i <= segs; i += 1) outer.push(`${(i / segs) * 30} 0`);
		outer.push("30 8");
		for (let i = 0; i <= segs; i += 1) outer.push(`${8 + (1 - i / segs) * 22} 8`);
		outer.push("8 22");
		for (let i = 0; i <= segs; i += 1) outer.push(`${8 + (i / segs) * 22} 22`);
		outer.push("30 30", "0 30", "0 0");
		const detailed = parseWktGeometry(`POLYGON((${outer.join(", ")}))`);
		if (detailed?.geojson.type === "Polygon" && "coordinates" in detailed.geojson) {
			const rings = detailed.geojson.coordinates as [number, number][][];
			const pt: [number, number] = [detailed.centroid.longitude, detailed.centroid.latitude];
			expect(pointInPlanarRing(pt, rings[0] ?? [])).toBe(true);
		} else {
			throw new Error("expected detailed concave polygon");
		}
	});

	it("takes an edge across the 180th meridian the short way, in an area, its hole, a line and an area around a pole", () => {
		const shapeOf = (wkt: string) => {
			const parsed = parseWktGeometry(wkt);
			if (parsed === undefined) throw new Error(`${wkt} isn't parsed`);
			const { latitude, longitude } = parsed.centroid;
			const holds = (lon: number, lat: number) => geoContains(parsed.geojson, [lon, lat]);
			return { ...parsed, holds, isCentred: holds(longitude, latitude) };
		};
		for (const ring of ["170 -20, -170 -20, -170 -10, 170 -10, 170 -20", "-170 -10, -170 -20, 170 -20, 170 -10, -170 -10"]) {
			const fiji = shapeOf(`POLYGON((${ring}))`);
			expect([fiji.holds(178, -15), fiji.holds(-178, -15), fiji.holds(0, -15), fiji.holds(0, 60), fiji.isCentred], ring).toEqual([true, true, false, false, true]);
		}
		const holed = shapeOf("POLYGON((170 -20, -170 -20, -170 0, 170 0, 170 -20),(-178 -12, -174 -12, -174 -8, -178 -8, -178 -12))");
		expect([holed.holds(175, -10), holed.holds(-176, -10), holed.isCentred]).toEqual([true, false, true]);
		expect(shapeOf("LINESTRING(170 10, -170 10)").centroid.longitude, "the middle of the line").toBeCloseTo(180);
		const arctic = shapeOf("POLYGON((0 70, 90 70, 180 70, -90 70, 0 70))");
		expect([arctic.holds(45, 85), arctic.holds(-135, 75), arctic.holds(45, 60), arctic.isCentred]).toEqual([true, true, false, true]);
		const world = shapeOf("POLYGON((-180 0, 180 0, 180 80, -180 80, -180 0))");
		expect([world.holds(0, 40), world.holds(0, -40)], "an edge of a whole turn follows its parallel").toEqual([true, false]);
	});

	it("returns undefined for malformed or out-of-range WGS84 values", () => {
		expect(parseWktGeometry("POLYGON((200 43, 201 43, 201 44, 200 43))")).toBeUndefined();
		expect(parseWktGeometry("POLYGON((-80 95, -79 95, -79 96, -80 95))")).toBeUndefined();
		expect(parseWktGeometry("NOT_WKT(1 2)")).toBeUndefined();
		expect(parseGeoBoxGeometry("44 -79 43 -78")).toBeUndefined();
		expect(parseGeoBoxGeometry("43 -190 44 -78")).toBeUndefined();
		expect(parseGeoBoxGeometry("1 2 3")).toBeUndefined();
	});
});
