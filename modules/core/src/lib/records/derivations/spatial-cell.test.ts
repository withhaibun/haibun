import { describe, expect, it } from "vitest";
import * as z from "zod";
import { expandedIri, GEO_LAT, GEO_LONG, NAMESPACE, SPATIAL_PREDICATE_TERMS } from "../../domains/vocabularies.js";
import { ACCESS_BROADEST_FIRST, LinkRelations, PersistedVertexSchema } from "../../domains/resources.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { declareDomain } from "../../domains/declared-at.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { CAUSED_REFUSAL } from "../../domains/refusal-terms.js";
import { MAX_BOX_CELLS, MAX_CELL_PRECISION, SearchConditionSchema, satisfies } from "../../steps/domains/quad-types.js";
import { partialCoordinatesRefusal, SPATIAL_CELL_FIELD } from "../../domains/query-surface.js";
import { querySurface } from "../../domains/hypermedia.js";
import { enforcedIriRefusal } from "../../domains/domains.js";
import { readDeclarationsOf } from "./read-records.js";
import {
	boxCoveringCondition,
	cellBoundsOf,
	cellKeyOf,
	cellsCoveringBox,
	exactBoxConditions,
	normalizeGeoFields,
	positionFromFields,
	MAX_COARSER_PRECISION,
	projectCoarserPlace,
	validateCoordinates,
} from "./spatial-cell.js";

const DECLARED_COORDS = { latitude: LinkRelations.LATITUDE.rel, longitude: LinkRelations.LONGITUDE.rel };
const PLACE_DECL = { id: "id", rels: DECLARED_COORDS, surface: { label: "SpatialPlace", properties: {}, references: {}, rels: {} } };

describe("spatial-cell", () => {
	it("encodes coordinates into hierarchical geohash cell keys where shorter prefixes contain longer ones", () => {
		const toronto = cellKeyOf(43.6532, -79.3832);
		expect(toronto).toHaveLength(12);
		const torontoCoarse = projectCoarserPlace({ id: "t1", latitude: 43.6532, longitude: -79.3832 }, PLACE_DECL, 5);
		const nearbyCoarse = projectCoarserPlace({ id: "t2", latitude: 43.654, longitude: -79.384 }, PLACE_DECL, 5);
		expect(torontoCoarse.cellKey).toBe(toronto.slice(0, 5));
		expect(torontoCoarse.cellKey).toBe(nearbyCoarse.cellKey);
		const bounds = torontoCoarse.bounds;
		expect(bounds).toEqual(cellBoundsOf(toronto.slice(0, 5)));
		expect(bounds?.south).toBeLessThanOrEqual(43.6532);
		expect(bounds?.north).toBeGreaterThanOrEqual(43.6532);
		expect(bounds?.west).toBeLessThanOrEqual(-79.3832);
		expect(bounds?.east).toBeGreaterThanOrEqual(-79.3832);
	});

	it("projects a coarser place by removing every term in SPATIAL_PREDICATE_TERMS, expanded IRIs, mapped property and edge fields, and spatialCell", () => {
		const domains = mapDefinitionsToDomains(
			[
				declareDomain({
					selectors: ["event-venue"],
					schema: PersistedVertexSchema.extend({
						id: z.string(),
						name: z.string(),
						customLat: z.number().optional(),
						customLon: z.number().optional(),
						venue: z.string().optional(),
						generatedAtTime: z.string(),
					}).strict(),
					description: "A record declaring mapped property coordinates and a renamed location edge",
					topology: {
						persistedAs: "EventVenue",
						id: "id",
						accessLevel: ACCESS_BROADEST_FIRST,
						properties: {
							id: LinkRelations.IDENTIFIER.rel,
							name: LinkRelations.NAME.rel,
							customLat: LinkRelations.LATITUDE.rel,
							customLon: LinkRelations.LONGITUDE.rel,
							generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
						},
						edges: { venue: { rel: LinkRelations.LOCATION.rel, range: "Place", reference: true } },
					},
				}),
			],
			resolveOrigin,
		);
		const eventDecl = readDeclarationsOf(domains).of("EventVenue");
		expect(eventDecl).toBeDefined();
		expect(eventDecl?.rels && "venue" in eventDecl.rels).toBe(false);
		expect(eventDecl?.surface.rels.venue).toBe(LinkRelations.LOCATION.rel);

		const fullRecord: Record<string, unknown> = { id: "p1", name: "Harbourfront", [SPATIAL_CELL_FIELD]: "dpz83", customLat: 43.6532, customLon: -79.3832, venue: "Place:secret" };
		for (const term of SPATIAL_PREDICATE_TERMS) {
			const isLat = term === GEO_LAT || term === `${NAMESPACE.geo}lat`;
			const isLon = term === GEO_LONG || term === `${NAMESPACE.geo}long`;
			fullRecord[term] = isLat ? 43.6532 : isLon ? -79.3832 : `value-for-${term}`;
			const expanded = expandedIri(term);
			if (expanded !== undefined) fullRecord[expanded] = isLat ? 43.6532 : isLon ? -79.3832 : `expanded-for-${term}`;
		}
		const projected = projectCoarserPlace(fullRecord, eventDecl, 4);
		expect(projected.cellKey).toBe(cellKeyOf(43.6532, -79.3832).slice(0, 4));
		expect(projected.bounds).toEqual(cellBoundsOf(projected.cellKey ?? ""));
		expect(projected.record).toEqual({ name: "Harbourfront" });
		expect(projected.leftOut).toEqual([LinkRelations.IDENTIFIER.rel, LinkRelations.LATITUDE.rel, LinkRelations.LONGITUDE.rel, LinkRelations.LOCATION.rel].sort());
		for (const term of SPATIAL_PREDICATE_TERMS) {
			expect(term in projected.record, `expected ${term} to be removed`).toBe(false);
			const expanded = expandedIri(term);
			if (expanded !== undefined) expect(expanded in projected.record, `expected ${expanded} to be removed`).toBe(false);
		}
		expect(SPATIAL_CELL_FIELD in projected.record).toBe(false);
		expect("customLat" in projected.record).toBe(false);
		expect("customLon" in projected.record).toBe(false);
		expect("venue" in projected.record).toBe(false);

		// Defensive check when a caller passes a declaration where one key carries both a non-spatial property rel and a spatial edge rel.
		// (Real domain registrations already reject punned keys via `punnedKeysRefusal`.)
		const dualProjected = projectCoarserPlace(
			{ id: "p3", name: "Dual", dualVenue: "Place:secret-dual" },
			{
				id: "id",
				rels: { name: LinkRelations.NAME.rel, dualVenue: LinkRelations.TAG.rel },
				surface: { label: "EventVenue", properties: {}, references: {}, rels: { dualVenue: LinkRelations.LOCATION.rel } },
			},
			4,
		);
		expect("dualVenue" in dualProjected.record).toBe(false);
		expect(dualProjected.record).toEqual({ name: "Dual" });

		const unplaced = projectCoarserPlace({ id: "p2", name: "Unplaced", ...Object.fromEntries(SPATIAL_PREDICATE_TERMS.map((term) => [term, "secret"])) }, undefined, 4);
		expect(unplaced.cellKey).toBeUndefined();
		expect(unplaced.bounds).toBeUndefined();
		expect(unplaced.record, "a record of a type that isn't declared keeps no field").toEqual({});

		expect(() => projectCoarserPlace({ id: "p1" }, PLACE_DECL, 0)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => projectCoarserPlace({ id: "p1" }, PLACE_DECL, MAX_CELL_PRECISION + 1)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(() => projectCoarserPlace({ id: "p1" }, PLACE_DECL, MAX_COARSER_PRECISION + 1), "a smaller cell holds one address").toThrow(
			expect.objectContaining({ name: CAUSED_REFUSAL }),
		);
	});

	it("keeps of a record with a coarser place only the declared fields that state no place, and no node within one", () => {
		const declaration = {
			id: "homepage",
			rels: {
				...DECLARED_COORDS,
				homepage: LinkRelations.NAME.rel,
				sameAs: LinkRelations.SAME_AS.rel,
				id: LinkRelations.IDENTIFIER.rel,
				name: LinkRelations.NAME.rel,
				tags: LinkRelations.TAG.rel,
				content: LinkRelations.CONTENT.rel,
			},
			surface: PLACE_DECL.surface,
		};
		const exact = { latitude: 43.6532, longitude: -79.3832 };
		const { record, leftOut } = projectCoarserPlace(
			{
				id: "43.6532,-79.3832",
				homepage: "geo:43.6532,-79.3832",
				sameAs: "geo:43.6532,-79.3832",
				name: "Harbour",
				tags: ["quay"],
				content: JSON.stringify(exact),
				position: "43.6532 -79.3832",
				"@id": "geo:43.6532,-79.3832",
				...exact,
			},
			declaration,
			4,
		);
		expect(record).toEqual({ name: "Harbour", tags: ["quay"] });
		expect(leftOut).toEqual(["IDENTIFIER", "NAME", "SAME_AS", "CONTENT", "LATITUDE", "LONGITUDE"].map((name) => LinkRelations[name as keyof typeof LinkRelations].rel).sort());
		expect(projectCoarserPlace({ tags: ["quay", { ...exact }] }, declaration, 4).record, "a list that holds a node").toEqual({});
		expect(JSON.stringify(record)).not.toContain("43.65");
	});

	it("refuses a type that declares a coordinate by its IRI beneath another relation, which every reader of the relation would take for a plain value", () => {
		const declares = (iri: string) => () =>
			mapDefinitionsToDomains(
				[
					declareDomain({
						selectors: ["hidden-place"],
						schema: PersistedVertexSchema.extend({ id: z.string(), north: z.number(), generatedAtTime: z.string() }).strict(),
						description: "A record whose coordinate is declared as a plain value",
						topology: {
							persistedAs: "HiddenPlace",
							id: "id",
							accessLevel: ACCESS_BROADEST_FIRST,
							properties: { id: LinkRelations.IDENTIFIER.rel, north: { rel: LinkRelations.VALUE.rel, iri }, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
						},
					}),
				],
				resolveOrigin,
			);
		const stated = [{ field: "north", stated: [LinkRelations.LATITUDE.rel] }];
		for (const iri of [GEO_LAT, LinkRelations.LATITUDE.uri]) expect(declares(iri)).toThrow(enforcedIriRefusal("HiddenPlace", stated));
	});

	it("names the fields and not their values where a record's coordinates conflict or aren't numbers, since a reader of its coarser place reads the refusal", () => {
		const exact = { latitude: 43.6532, longitude: -79.3832 };
		for (const alias of [43.7, "43.6532N"]) {
			const refused = () => projectCoarserPlace({ ...exact, [GEO_LAT]: alias }, PLACE_DECL, 4);
			expect(refused).toThrow(GEO_LAT);
			expect(refused).not.toThrow("43.");
		}
	});

	it("refuses a persisted type declaring only one of latitude or longitude", () => {
		const halfLat = declareDomain({
			selectors: ["half-lat"],
			schema: PersistedVertexSchema.extend({ id: z.string(), lat: z.number(), generatedAtTime: z.string() }).strict(),
			description: "Declares only latitude",
			topology: {
				persistedAs: "HalfLat",
				id: "id",
				accessLevel: ACCESS_BROADEST_FIRST,
				properties: { id: LinkRelations.IDENTIFIER.rel, lat: LinkRelations.LATITUDE.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
			},
		});
		expect(() => querySurface({ schema: halfLat.schema, topology: halfLat.topology })).toThrow(partialCoordinatesRefusal("HalfLat", "lat"));
		const halfLon = declareDomain({
			selectors: ["half-lon"],
			schema: PersistedVertexSchema.extend({ id: z.string(), lon: z.number(), generatedAtTime: z.string() }).strict(),
			description: "Declares only longitude",
			topology: {
				persistedAs: "HalfLon",
				id: "id",
				accessLevel: ACCESS_BROADEST_FIRST,
				properties: { id: LinkRelations.IDENTIFIER.rel, lon: LinkRelations.LONGITUDE.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
			},
		});
		expect(() => querySurface({ schema: halfLon.schema, topology: halfLon.topology })).toThrow(partialCoordinatesRefusal("HalfLon", "lon"));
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

		const southOfToronto = { south: 42, north: 43, west: -80, east: -79 };
		const exact = exactBoxConditions(southOfToronto, DECLARED_COORDS);
		expect(exact).toHaveLength(3);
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
