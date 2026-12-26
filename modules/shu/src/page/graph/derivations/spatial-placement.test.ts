import { describe, expect, it } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { resolveSpatialPlacement, type TSpatialCatalog, type TSpatialTypeMeta } from "./spatial-placement.js";
import { DEFAULT_FLAT_MAP, FLAT_MAP_PROJECTION } from "./spatial-projection.js";

const catalog: TSpatialCatalog = {
	typeMeta: (type): TSpatialTypeMeta | undefined => {
		if (type === "CustomSpot") {
			return { rels: { lat: LinkRelations.LATITUDE.rel, lon: LinkRelations.LONGITUDE.rel } };
		}
		if (type === "GeoArea") {
			return { rels: { wkt: LinkRelations.AS_WKT.rel, bbox: LinkRelations.BOX.rel } };
		}
		if (type === "GeoEvent") {
			return { edges: { location: { rel: LinkRelations.LOCATION.rel }, spatialCoverage: { rel: LinkRelations.SPATIAL_COVERAGE.rel } } };
		}
		return undefined;
	},
};

describe("spatial placement", () => {
	it("uses core's positionFromFields with declared rels so lat/lon fields place properly", () => {
		const res = resolveSpatialPlacement(
			[
				{ id: "toronto", type: "CustomSpot", properties: { lat: 43.6532, lon: -79.3832 } },
				{ id: "paris", type: "CustomSpot", properties: { lat: 48.8566, lon: 2.3522 } },
			],
			[],
			catalog,
		);
		expect(res.unplacedIds).toEqual([]);
		expect(res.places.get("toronto")?.unplaced).toBeUndefined();
		expect(res.places.get("paris")?.unplaced).toBeUndefined();
		expect((res.places.get("paris")?.x ?? 0) > (res.places.get("toronto")?.x ?? 0)).toBe(true);
		expect(res.density.flatMap((bucket) => bucket.recordIds).sort()).toEqual(["paris", "toronto"]);
	});

	it("resolves geosparql:asWKT and schema:box regions into shapes anchored at their centroids", () => {
		const res = resolveSpatialPlacement(
			[
				{ id: "area-wkt", type: "GeoArea", displayLabel: "Downtown", properties: { wkt: "POLYGON((-80 43, -79 43, -79 44, -80 44, -80 43))" } },
				{ id: "area-box", type: "GeoArea", displayLabel: "Box", properties: { bbox: "48 2 49 3" } },
			],
			[],
			catalog,
		);
		expect(res.shapes).toHaveLength(2);
		expect(res.shapes[0]).toMatchObject({ id: "area-wkt", label: "Downtown", latitude: expect.closeTo(43.5, 1), longitude: expect.closeTo(-79.5, 1) });
		expect(res.shapes[1]).toMatchObject({ id: "area-box", label: "Box", latitude: expect.closeTo(48.5, 1), longitude: expect.closeTo(2.5, 1) });
	});

	it("resolves multiple location edges deterministically in declared order regardless of edge arrival order", () => {
		const nodes = [
			{ id: "ev", type: "GeoEvent", properties: {} },
			{ id: "toronto", type: "CustomSpot", properties: { lat: 43.65, lon: -79.38 } },
			{ id: "paris", type: "CustomSpot", properties: { lat: 48.86, lon: 2.35 } },
		];
		const edgesA = [
			{ from: "ev", to: "paris", predicate: "spatialCoverage" },
			{ from: "ev", to: "toronto", predicate: "location" },
		];
		const edgesB = [...edgesA].reverse();
		const resA = resolveSpatialPlacement(nodes, edgesA, catalog);
		const resB = resolveSpatialPlacement(nodes, edgesB, catalog);
		expect(resA.places.get("ev")).toEqual(resB.places.get("ev"));
		expect(resA.places.get("ev")).toMatchObject({ latitude: 43.65, longitude: -79.38 });
	});

	it("places unlocated, hidden-place, and pole-beyond-Mercator records in the outOfPicture station", () => {
		const res = resolveSpatialPlacement(
			[
				{ id: "unlocated", type: "GeoEvent", properties: {} },
				{ id: "linked-private", type: "GeoEvent", properties: {} },
				{ id: "north-pole", type: "CustomSpot", properties: { lat: 89.9, lon: 0 } },
			],
			[{ from: "linked-private", to: "hidden-home", predicate: "location" }],
			catalog,
			{ map: { ...DEFAULT_FLAT_MAP, kind: FLAT_MAP_PROJECTION.mercator } },
		);
		expect(res.unplacedIds).toEqual(["linked-private", "north-pole", "unlocated"]);
		expect(res.stationBounds).toBeDefined();
		for (const id of res.unplacedIds) {
			expect(res.places.get(id)?.unplaced).toBe(true);
		}
	});
});
