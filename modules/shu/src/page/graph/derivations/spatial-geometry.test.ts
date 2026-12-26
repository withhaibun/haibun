import { describe, expect, it } from "vitest";
import { parseGeoBoxGeometry, parseWktGeometry } from "./spatial-geometry.js";

describe("spatial geometry parsing", () => {
	it("parses WKT POINT, LINESTRING, POLYGON (with optional CRS prefix) and MULTIPOLYGON into GeoJSON and centroids", () => {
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

	it("parses schema:box normally and across the 180th meridian", () => {
		const box = parseGeoBoxGeometry("43.5 -79.6 43.9 -79.1");
		expect(box).toMatchObject({ kind: "Polygon", centroid: { latitude: expect.closeTo(43.7, 1), longitude: expect.closeTo(-79.35, 1) } });

		const antimeridian = parseGeoBoxGeometry("-18 175 -16 -175");
		expect(antimeridian?.kind).toBe("MultiPolygon");
		expect(antimeridian?.geojson).toMatchObject({ type: "MultiPolygon" });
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
