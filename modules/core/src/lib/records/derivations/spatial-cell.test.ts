import { describe, expect, it } from "vitest";
import { GEO_LAT, GEO_LONG, NAMESPACE } from "../../domains/vocabularies.js";
import { LinkRelations } from "../../domains/resources.js";
import { CAUSED_REFUSAL } from "../../domains/refusal-terms.js";
import { MAX_BOX_CELLS, SearchConditionSchema, satisfies } from "../../steps/domains/quad-types.js";
import { SPATIAL_CELL_FIELD } from "../../domains/query-surface.js";
import {
	boxCoveringCondition,
	cellBoundsOf,
	cellKeyOf,
	cellsCoveringBox,
	coarserCellOf,
	exactBoxConditions,
	inBox,
	normalizeGeoFields,
	positionFromFields,
	validateCoordinates,
} from "./spatial-cell.js";

const DECLARED_COORDS = { latitude: LinkRelations.LATITUDE.rel, longitude: LinkRelations.LONGITUDE.rel };

describe("spatial-cell", () => {
	it("encodes coordinates into hierarchical geohash cell keys where shorter prefixes contain longer ones", () => {
		const toronto = cellKeyOf(43.6532, -79.3832);
		const nearby = cellKeyOf(43.654, -79.384);
		expect(toronto).toHaveLength(12);
		expect(coarserCellOf(toronto, 5)).toBe(toronto.slice(0, 5));
		expect(coarserCellOf(toronto, 5)).toBe(coarserCellOf(nearby, 5));
		const bounds = cellBoundsOf(coarserCellOf(toronto, 5));
		expect(bounds.south).toBeLessThanOrEqual(43.6532);
		expect(bounds.north).toBeGreaterThanOrEqual(43.6532);
		expect(bounds.west).toBeLessThanOrEqual(-79.3832);
		expect(bounds.east).toBeGreaterThanOrEqual(-79.3832);
	});

	it("handles the poles and both sides of the 180th meridian without throwing or returning invalid cells", () => {
		const northPole = cellKeyOf(90, 0, 6);
		const southPole = cellKeyOf(-90, 0, 6);
		const westOfLine = cellKeyOf(0, -180, 6);
		const eastOfLine = cellKeyOf(0, 180, 6);
		const justWest = cellKeyOf(0, -179.9999, 6);
		const justEast = cellKeyOf(0, 179.9999, 6);

		for (const key of [northPole, southPole, westOfLine, eastOfLine, justWest, justEast]) {
			expect(key).toMatch(/^[0-9bcdefghjkmnpqrstuvwxyz]{6}$/);
		}
		expect(cellBoundsOf(northPole).north).toBe(90);
		expect(cellBoundsOf(southPole).south).toBe(-90);
		expect(eastOfLine).toBe(westOfLine);
		expect(justWest[0]).toBe(westOfLine[0]);
		expect(justEast[0]).not.toBe(westOfLine[0]);
	});

	it("refuses out-of-range or non-finite coordinates, invalid boxes, and oversized maxCells with CausedRefusal", () => {
		expect(() => cellKeyOf(91, 0)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => cellKeyOf(-90.1, 0)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => cellKeyOf(0, 181)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => cellKeyOf(0, -181)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => cellKeyOf(Number.NaN, 0)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => cellKeyOf(0, Number.POSITIVE_INFINITY)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => cellsCoveringBox({ south: 10, north: 5, west: 0, east: 10 })).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => cellsCoveringBox({ south: 0, north: 1, west: 0, east: 1 }, { maxCells: MAX_BOX_CELLS + 1 })).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => coarserCellOf("dpz83", 0)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => coarserCellOf("dpz83", 9)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => validateCoordinates({ latitude: 999, longitude: 0 }, DECLARED_COORDS, "SpatialPlace")).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => validateCoordinates({ latitude: 0, longitude: 200 }, DECLARED_COORDS, "SpatialPlace")).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
	});

	it("covers a normal box and a box crossing the 180th meridian with bounded whole-cell prefixes", () => {
		const normal = { south: 43.6, north: 43.7, west: -79.45, east: -79.35 };
		const normalCells = cellsCoveringBox(normal, { maxCells: 32 });
		expect(normalCells.length).toBeGreaterThan(0);
		expect(normalCells.length).toBeLessThanOrEqual(32);
		const insideNormal = cellKeyOf(43.6532, -79.3832);
		const outsideNormal = cellKeyOf(45.5017, -73.5673);
		expect(normalCells.some((prefix) => insideNormal.startsWith(prefix))).toBe(true);
		expect(normalCells.some((prefix) => outsideNormal.startsWith(prefix))).toBe(false);

		const acrossMeridian = { south: -20, north: -15, west: 175, east: -175 };
		const acrossCells = cellsCoveringBox(acrossMeridian, { maxCells: 32 });
		expect(acrossCells.length).toBeGreaterThan(1);
		expect(acrossCells.length).toBeLessThanOrEqual(32);
		const fijiEast = cellKeyOf(-18, 178);
		const fijiWest = cellKeyOf(-17, -178);
		const farAway = cellKeyOf(43.6532, -79.3832);
		const condition = boxCoveringCondition(acrossMeridian, { maxCells: 32 });
		expect(condition.predicate).toBe(SPATIAL_CELL_FIELD);
		expect(condition.operator).toBe("startsWith");
		expect(satisfies(fijiEast, condition)).toBe(true);
		expect(satisfies(fijiWest, condition)).toBe(true);
		expect(satisfies(farAway, condition)).toBe(false);

		const eastEdge = { south: -1, north: 1, west: 179, east: 180 };
		const eastEdgeCondition = boxCoveringCondition(eastEdge, { maxCells: 32 });
		expect(satisfies(cellKeyOf(0, -180), eastEdgeCondition)).toBe(true);
		expect(satisfies(cellKeyOf(0, 180), eastEdgeCondition)).toBe(true);
		expect(inBox(0, -180, eastEdge)).toBe(true);
		expect(inBox(0, 180, eastEdge)).toBe(true);
		expect(inBox(-18, 178, acrossMeridian)).toBe(true);
		expect(inBox(-17, -178, acrossMeridian)).toBe(true);
		expect(inBox(43.65, -79.38, acrossMeridian)).toBe(false);

		const southOfToronto = { south: 42, north: 43, west: -80, east: -79 };
		const exact = exactBoxConditions(southOfToronto, DECLARED_COORDS);
		expect(exact).toHaveLength(3);
		expect(inBox(43.65, -79.38, southOfToronto)).toBe(false);
		expect(inBox(42.5, -79.5, southOfToronto)).toBe(true);
		expect(exactBoxConditions(eastEdge, DECLARED_COORDS)).toHaveLength(3);
		expect(exactBoxConditions(acrossMeridian, DECLARED_COORDS)).toHaveLength(3);
		expect(exactBoxConditions(acrossMeridian, DECLARED_COORDS)[2]).toEqual({ predicate: "longitude", operator: "outside", value: "-175", value2: "175" });
		expect(() => exactBoxConditions(acrossMeridian, {})).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
	});

	it("normalizes geo:lat and geo:long aliases only when the type declares canonical latitude and longitude fields", () => {
		const fromCompact = normalizeGeoFields({ [GEO_LAT]: 43.65, [GEO_LONG]: -79.38, name: "Harbour" }, DECLARED_COORDS);
		expect(fromCompact).toEqual({ [LinkRelations.LATITUDE.rel]: 43.65, [LinkRelations.LONGITUDE.rel]: -79.38, name: "Harbour" });
		expect(GEO_LAT in fromCompact).toBe(false);
		expect(GEO_LONG in fromCompact).toBe(false);

		const fromExpanded = normalizeGeoFields({ [`${NAMESPACE.geo}lat`]: "43.65", [`${NAMESPACE.geo}long`]: "-79.38" }, DECLARED_COORDS);
		expect(fromExpanded).toEqual({ [LinkRelations.LATITUDE.rel]: 43.65, [LinkRelations.LONGITUDE.rel]: -79.38 });

		const matching = normalizeGeoFields({ [LinkRelations.LATITUDE.rel]: 43.65, [GEO_LAT]: 43.65 }, DECLARED_COORDS);
		expect(matching).toEqual({ [LinkRelations.LATITUDE.rel]: 43.65 });

		expect(() => normalizeGeoFields({ [LinkRelations.LATITUDE.rel]: 43.65, [GEO_LAT]: 44.0 }, DECLARED_COORDS)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));

		expect(normalizeGeoFields({ latitude: 0, longitude: 180 }, DECLARED_COORDS)).toEqual({ latitude: 0, longitude: -180 });
		expect(normalizeGeoFields({ latitude: 0, longitude: 180, [GEO_LONG]: -180 }, DECLARED_COORDS)).toEqual({ latitude: 0, longitude: -180 });

		// Undeclared types are left untouched instead of guessing `latitude` / `longitude`.
		expect(normalizeGeoFields({ [GEO_LAT]: 43.65, [GEO_LONG]: -79.38 })).toEqual({ [GEO_LAT]: 43.65, [GEO_LONG]: -79.38 });
	});

	it("refuses between and outside conditions that omit value2", () => {
		expect(SearchConditionSchema.safeParse({ predicate: "longitude", operator: "between", value: "0" }).success).toBe(false);
		expect(SearchConditionSchema.safeParse({ predicate: "longitude", operator: "outside", value: "0" }).success).toBe(false);
		expect(SearchConditionSchema.safeParse({ predicate: "longitude", operator: "between", value: "0", value2: "10" }).success).toBe(true);
		expect(SearchConditionSchema.safeParse({ predicate: "longitude", operator: "outside", value: "-175", value2: "175" }).success).toBe(true);
	});

	it("derives position only from declared schema:latitude and schema:longitude fields", () => {
		const pos = positionFromFields({ lat: 43.6532, lng: -79.3832 }, { lat: LinkRelations.LATITUDE.rel, lng: LinkRelations.LONGITUDE.rel });
		expect(pos).toEqual({ latitude: 43.6532, longitude: -79.3832, cellKey: cellKeyOf(43.6532, -79.3832) });
		expect(positionFromFields({ lat: 43.6532 }, { lat: LinkRelations.LATITUDE.rel, lng: LinkRelations.LONGITUDE.rel })).toBeUndefined();
		expect(positionFromFields({ latitude: 43.6532, longitude: -79.3832 })).toBeUndefined();
	});
});
