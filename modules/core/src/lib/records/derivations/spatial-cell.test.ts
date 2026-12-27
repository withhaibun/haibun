import { MADE_HERE } from "../../domains/record-identity.js";
import { enforcedRelationsOf } from "../../domains/link-relations.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { expandedIri, GEO_LAT, GEO_LONG, NAMESPACE, SPATIAL_PREDICATE_TERMS } from "../../domains/vocabularies.js";
import { ACCESS_BROADEST_FIRST, LinkRelations, PersistedVertexSchema } from "../../domains/resources.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { iriIn, namespacesOfType } from "../../domains/context-terms.js";
import { declareDomain } from "../../domains/declared-at.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { CAUSED_REFUSAL } from "../../domains/refusal-terms.js";
import type { TEdgeDef, TPropertyDef } from "../../domains/domain-topology.js";
import { MAX_BOX_CELLS, SearchConditionSchema, satisfies } from "../../steps/domains/quad-types.js";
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
		const torontoCoarse = projectCoarserPlace({ id: "t1", latitude: 43.6532, longitude: -79.3832 }, PLACE_DECL, { shared: [], precision: 5 });
		const nearbyCoarse = projectCoarserPlace({ id: "t2", latitude: 43.654, longitude: -79.384 }, PLACE_DECL, { shared: [], precision: 5 });
		expect(torontoCoarse.cellKey).toBe(toronto.slice(0, 5));
		expect(torontoCoarse.cellKey).toBe(nearbyCoarse.cellKey);
		const bounds = torontoCoarse.bounds;
		expect(bounds).toEqual(cellBoundsOf(toronto.slice(0, 5)));
		expect(bounds?.south).toBeLessThanOrEqual(43.6532);
		expect(bounds?.north).toBeGreaterThanOrEqual(43.6532);
		expect(bounds?.west).toBeLessThanOrEqual(-79.3832);
		expect(bounds?.east).toBeGreaterThanOrEqual(-79.3832);
	});

	it("shares of a record with a coarser place only the fields it names, and refuses each term of a place, under any spelling or declared field", () => {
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
						identity: MADE_HERE,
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
		if (eventDecl === undefined) throw new Error("expected the EventVenue declaration");
		const projected = projectCoarserPlace(fullRecord, eventDecl, { shared: ["name"], precision: 4 });
		expect(projected.record, "only what is named is shared").toEqual({ name: "Harbourfront" });
		expect(projected.cellKey).toBe(cellKeyOf(43.6532, -79.3832).slice(0, 4));
		expect(projected.bounds).toEqual(cellBoundsOf(projected.cellKey ?? ""));
		for (const field of Object.keys(fullRecord).filter((name) => name !== "name"))
			expect(() => projectCoarserPlace(fullRecord, eventDecl, { shared: ["name", field], precision: 4 }), field).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		expect(projectCoarserPlace({ id: "p2", name: "Unplaced" }, eventDecl, { shared: ["name"], precision: 4 })).toEqual({
			record: { name: "Unplaced" },
			cellKey: undefined,
			bounds: undefined,
		});
		for (const precision of [0, MAX_COARSER_PRECISION + 1])
			expect(() => projectCoarserPlace({ id: "p1" }, PLACE_DECL, { shared: [], precision })).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
	});

	it("refuses to share a field that names the record, holds a node, or states its content, a digest or a file of this computer", () => {
		const withheld = ["IDENTIFIER", "SAME_AS", "CONTENT", "CONTENT_DIGEST", "SOURCE_DIGEST", "TEXT_DIGEST", "HOST_PATH", "LATITUDE", "LOCATION"] as const;
		const declaration = {
			id: "homepage",
			rels: { ...Object.fromEntries(withheld.map((name) => [name, LinkRelations[name].rel])), homepage: LinkRelations.NAME.rel, tags: LinkRelations.TAG.rel },
			surface: PLACE_DECL.surface,
		};
		const sharing =
			(field: string, value: unknown = "x") =>
			() =>
				projectCoarserPlace({ [field]: value }, declaration, { shared: [field], precision: 4 });
		for (const field of [...withheld, "homepage", "undeclared"]) expect(sharing(field), field).toThrow(field);
		expect(sharing("tags", ["quay", { latitude: 43.6532 }]), "a list that holds a node").toThrow("tags");
		expect(sharing("tags", ["quay"])().record).toEqual({ tags: ["quay"] });
	});

	it("refuses a type that declares a coordinate by its IRI beneath another relation, which every reader of the relation would take for a plain value", () => {
		const declares =
			(north: TPropertyDef, edges: Record<string, TEdgeDef> = {}, namespaces: Record<string, string> = {}) =>
			() =>
				mapDefinitionsToDomains(
					[
						declareDomain({
							selectors: ["hidden-place"],
							schema: PersistedVertexSchema.extend({ id: z.string(), north: z.number(), generatedAtTime: z.string() }).strict(),
							description: "A record whose coordinate is declared as a plain value",
							topology: {
								persistedAs: "HiddenPlace",
								identity: MADE_HERE,
								id: "id",
								accessLevel: ACCESS_BROADEST_FIRST,
								properties: { id: LinkRelations.IDENTIFIER.rel, north, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
								edges,
								namespaces,
							},
						}),
					],
					resolveOrigin,
				);
		const stated = [{ field: "north", stated: [LinkRelations.LATITUDE.rel] }];
		for (const iri of [GEO_LAT, LinkRelations.LATITUDE.uri, "http://schema.org/latitude"])
			expect(declares({ rel: LinkRelations.VALUE.rel, iri })).toThrow(enforcedIriRefusal("HiddenPlace", stated));
		expect(declares({ rel: LinkRelations.VALUE.rel, iri: "place:latitude" }, {}, { place: NAMESPACE.schema }), "a prefix the type binds to a standard's namespace").toThrow(
			enforcedIriRefusal("HiddenPlace", stated),
		);
		const site = { rel: LinkRelations.IS_RELATED_TO.rel, iri: LinkRelations.LOCATION.uri, range: "HiddenPlace" };
		expect(declares(LinkRelations.LATITUDE.rel, { site })).toThrow(enforcedIriRefusal("HiddenPlace", [{ field: "site", stated: [LinkRelations.LOCATION.rel] }]));
	});

	it("finds each relation that a store acts on by its compact IRI, and by the IRI that the served context expands it to", () => {
		for (const { rel, uri } of [LinkRelations.REVOKED, LinkRelations.ALLOWED_ACTION, LinkRelations.HOST_PATH, LinkRelations.LOCATION])
			for (const term of [uri, iriIn(namespacesOfType({}), uri)]) expect(enforcedRelationsOf(term), term).toContain(rel);
		expect(enforcedRelationsOf(LinkRelations.NAME.uri)).toEqual([]);
	});

	it("names the fields and not their values where a record's coordinates conflict or aren't numbers, since a reader of its coarser place reads the refusal", () => {
		const exact = { latitude: 43.6532, longitude: -79.3832 };
		for (const alias of [43.7, "43.6532N"]) {
			const refused = () => projectCoarserPlace({ ...exact, [GEO_LAT]: alias }, PLACE_DECL, { shared: [], precision: 4 });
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
				identity: MADE_HERE,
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
				identity: MADE_HERE,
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

		const [alias, fields] = [{ [GEO_LAT]: 43.65 }, [44.0, "north", null].map((latitude) => ({ [LinkRelations.LATITUDE.rel]: latitude }))];
		for (const stated of fields)
			for (const inEitherOrder of [
				{ ...stated, ...alias },
				{ ...alias, ...stated },
			])
				expect(() => normalizeGeoFields(inEitherOrder, DECLARED_COORDS), JSON.stringify(inEitherOrder)).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));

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
