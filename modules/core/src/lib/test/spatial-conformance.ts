/**
 * Reusable conformance tests for spatial cell keys, multi-prefix box filters, cell-prefix density counts, and privacy of
 * private places (direct and via edges). Every store backend runs this same specification.
 */
import { MADE_HERE } from "../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Access, ACCESS_BROADEST_FIRST, AccessQuery, LinkRelations, PersistedVertexSchema, type TRegisteredDomain } from "../domains/resources.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { declareDomain } from "../domains/declared-at.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { callerAt, runInCall } from "../domains/capability-context.js";
import { EVERY_ACTION, readAction } from "../domains/actions.js";
import { DensityQuerySchema, GraphQuerySchema, holdsOneOf, MAX_BOX_CELLS, MAX_CELL_PRECISION, pageBound, startsWithOneOf } from "../steps/domains/quad-types.js";
import type { IQuadStore } from "../steps/ports.js";
import { referenceTo } from "../records/domains/unit.js";
import { SPATIAL_CELL_FIELD } from "../domains/query-surface.js";
import { boxCoveringCondition, cellKeyOf, exactBoxConditions } from "../records/derivations/spatial-cell.js";
import { WINDOW_BY } from "../records/domains/time-window.js";
import { GEO_LAT, GEO_LONG } from "../domains/vocabularies.js";
import { readDeclarationsOf } from "../records/derivations/read-records.js";
import { resolvedPositionOf } from "../records/pipelines/record-position.js";
import { CAUSED_REFUSAL } from "../domains/refusal-terms.js";
import { WRITER_DEFINITIONS } from "./declared-types.js";
import { mergedAt } from "./lib.js";

const PLACE = "SpatialPlace";
const NOTE = "SpatialNote";
const GENERATED_AT = "2026-01-10T00:00:00.000Z";

const PlaceSchema = PersistedVertexSchema.extend({ id: z.string(), name: z.string(), latitude: z.number(), longitude: z.number(), generatedAtTime: z.string() }).strict();

const NoteSchema = PersistedVertexSchema.extend({ id: z.string(), name: z.string(), contentLocation: z.string().optional(), generatedAtTime: z.string() }).strict();

export const SPATIAL_DOMAINS: Record<string, TRegisteredDomain> = mapDefinitionsToDomains(
	[
		declareDomain({
			selectors: ["spatial-place"],
			schema: PlaceSchema,
			description: "A place with WGS84 latitude and longitude coordinates",
			topology: {
				persistedAs: PLACE,
				identity: MADE_HERE,
				id: "id",
				accessLevel: ACCESS_BROADEST_FIRST,
				properties: {
					id: LinkRelations.IDENTIFIER.rel,
					name: LinkRelations.NAME.rel,
					latitude: LinkRelations.LATITUDE.rel,
					longitude: LinkRelations.LONGITUDE.rel,
					generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
				},
				sortColumns: { generatedAtTime: "TIMESTAMPTZ", name: "TEXT" },
			},
		}),
		declareDomain({
			selectors: ["spatial-note"],
			schema: NoteSchema,
			description: "A note linked to a place via contentLocation",
			topology: {
				persistedAs: NOTE,
				identity: MADE_HERE,
				id: "id",
				accessLevel: ACCESS_BROADEST_FIRST,
				properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
				edges: { contentLocation: { rel: LinkRelations.CONTENT_LOCATION.rel, range: PLACE, reference: true } },
				sortColumns: { generatedAtTime: "TIMESTAMPTZ", name: "TEXT" },
			},
		}),
		...WRITER_DEFINITIONS,
	],
	resolveOrigin,
);

const placeNode = (id: string, name: string, latitude: number, longitude: number, accessLevel: (typeof ACCESS_BROADEST_FIRST)[number]) => ({
	"@type": PLACE,
	id,
	name,
	latitude,
	longitude,
	accessLevel,
	generatedAtTime: GENERATED_AT,
});

const asCaller = <T>(held: readonly string[], run: () => Promise<T>): Promise<T> => runInCall(callerAt({ held: [...held], principal: undefined }), run);

export function runSpatialConformance(name: string, make: (domains: Record<string, TRegisteredDomain>) => Promise<IQuadStore>): void {
	describe(`spatial conformance (${name})`, () => {
		it("filters boxes across the 180th meridian using one multi-prefix startsWith condition", async () => {
			const store = await make(SPATIAL_DOMAINS);
			await store.create(placeNode("fiji-e", "Suva", -18.14, 178.44, Access.unrestricted));
			await store.create(placeNode("fiji-w", "Taveuni", -16.82, -179.96, Access.unrestricted));
			await store.create(placeNode("fiji-outside", "Just west of box", -18, 174.9, Access.unrestricted));
			await store.create(placeNode("meridian-w", "Anti-west", 0, -180, Access.unrestricted));
			await store.create(placeNode("meridian-e", "Anti-east", 0, 180, Access.unrestricted));
			await store.create(placeNode("just-west", "Just west of meridian", 0, 179.9998, Access.unrestricted));
			await store.create(placeNode("toronto", "Toronto", 43.65, -79.38, Access.unrestricted));

			const box = { south: -20, north: -15, west: 175, east: -175 };
			const placeRels = readDeclarationsOf(SPATIAL_DOMAINS).of(PLACE)?.rels ?? {};
			const page = await asCaller([readAction(Access.unrestricted)], () =>
				store.readRecords(GraphQuerySchema.parse({ label: PLACE, accessLevel: AccessQuery.all, filters: exactBoxConditions(box, placeRels), bound: pageBound(10) })),
			);
			expect(page.vertices.map((vertex) => vertex.id).sort()).toEqual(["fiji-e", "fiji-w"]);

			expect(cellKeyOf(0, 180)).toBe(cellKeyOf(0, -180));
			const meridianEastStored = await asCaller([readAction(Access.unrestricted)], () =>
				store.readRecords(GraphQuerySchema.parse({ label: PLACE, named: ["meridian-e"], accessLevel: AccessQuery.all, bound: pageBound(1) })),
			);
			expect(meridianEastStored.vertices[0]?.longitude).toBe(-180);

			const westMeridian = { south: -1, north: 1, west: -180, east: -179 };
			const westMeridianPage = await asCaller([readAction(Access.unrestricted)], () =>
				store.readRecords(GraphQuerySchema.parse({ label: PLACE, accessLevel: AccessQuery.all, filters: exactBoxConditions(westMeridian, placeRels), bound: pageBound(10) })),
			);
			expect(westMeridianPage.vertices.map((vertex) => vertex.id).sort()).toEqual(["meridian-e", "meridian-w"]);

			const eastEdge = { south: -1, north: 1, west: 179.9999, east: 180 };
			const edgePage = await asCaller([readAction(Access.unrestricted)], () =>
				store.readRecords(GraphQuerySchema.parse({ label: PLACE, accessLevel: AccessQuery.all, filters: exactBoxConditions(eastEdge, placeRels), bound: pageBound(10) })),
			);
			expect(edgePage.vertices.map((vertex) => vertex.id).sort()).toEqual(["meridian-e", "meridian-w"]);

			// Toronto (43.65, -79.38) sits in a coarse covering cell for a box ending at north=43, but exactBoxConditions excludes it.
			const southOfToronto = { south: 42, north: 43, west: -80, east: -79 };
			const exactPage = await asCaller([readAction(Access.unrestricted)], () =>
				store.readRecords(GraphQuerySchema.parse({ label: PLACE, accessLevel: AccessQuery.all, filters: exactBoxConditions(southOfToronto, placeRels), bound: pageBound(10) })),
			);
			expect(exactPage.vertices).toEqual([]);

			const aroundToronto = { south: 43, north: 44, west: -80, east: -79 };
			const torontoPage = await asCaller([readAction(Access.unrestricted)], () =>
				store.readRecords(GraphQuerySchema.parse({ label: PLACE, accessLevel: AccessQuery.all, filters: exactBoxConditions(aroundToronto, placeRels), bound: pageBound(10) })),
			);
			expect(torontoPage.vertices.map((vertex) => vertex.id)).toEqual(["toronto"]);

			const drawn = await asCaller([readAction(Access.unrestricted)], () =>
				store.getClusteredQuads({ perTypeLimit: 10, types: [PLACE], accessLevel: AccessQuery.all, records: "drawn" }),
			);
			const torontoPreds = drawn.quads.filter((q) => q.subject === "toronto").map((q) => q.predicate);
			expect(torontoPreds).toContain("latitude");
			expect(torontoPreds).toContain("longitude");

			expect(() => exactBoxConditions(aroundToronto, {})).toThrow(expect.objectContaining({ name: CAUSED_REFUSAL }));
		});

		it("groups density counts by cell-key prefix, counts a disclosed record for an unrestricted caller as it counts an unrestricted one, and counts no confidential record for it", async () => {
			const store = await make(SPATIAL_DOMAINS);
			await asCaller([EVERY_ACTION], async () => {
				await store.create(placeNode("pub-1", "Unrestricted A", 43.6532, -79.3832, Access.unrestricted));
				await store.create(placeNode("pub-2", "Unrestricted B", 43.654, -79.384, Access.unrestricted));
				await mergedAt(store, placeNode("open-1", "Opened C", 45.5017, -73.5673, Access.disclosed), Access.disclosed);
				await store.create(placeNode("priv-1", "Confidential Home", 43.6532, -79.3832, Access.confidential));
			});

			const torontoCell = cellKeyOf(43.6532, -79.3832).slice(0, 4);
			const montrealCell = cellKeyOf(45.5017, -73.5673).slice(0, 4);

			const pubDensity = await asCaller([readAction(Access.unrestricted)], () =>
				store.density({ label: PLACE, groupBy: SPATIAL_CELL_FIELD, prefixLength: 4, accessLevel: AccessQuery.all }),
			);
			expect(pubDensity.buckets).toEqual([{ [torontoCell]: 2, [montrealCell]: 1 }]);

			const pubBox = await asCaller([readAction(Access.unrestricted)], () =>
				store.readRecords(
					GraphQuerySchema.parse({
						label: PLACE,
						accessLevel: AccessQuery.all,
						filters: [boxCoveringCondition({ south: 43.6, north: 43.7, west: -79.45, east: -79.35 })],
						bound: pageBound(10),
					}),
				),
			);
			expect(pubBox.vertices.map((v) => v.id).sort()).toEqual(["pub-1", "pub-2"]);

			const allDensity = await asCaller([readAction(Access.confidential)], () =>
				store.density({ label: PLACE, groupBy: SPATIAL_CELL_FIELD, prefixLength: 4, accessLevel: AccessQuery.all }),
			);
			expect(allDensity.buckets).toEqual([{ [torontoCell]: 3, [montrealCell]: 1 }]);

			// A cell containing only a private place yields no records when filtered by spatialCell as an unrestricted caller.
			await asCaller([EVERY_ACTION], async () => {
				await store.create(placeNode("priv-only", "Confidential Only", 49.2827, -123.1207, Access.confidential));
			});
			const vancouverPrefix = cellKeyOf(49.2827, -123.1207).slice(0, 5);
			const pubFilteredPrivate = await asCaller([readAction(Access.unrestricted)], () =>
				store.readRecords(
					GraphQuerySchema.parse({ label: PLACE, accessLevel: AccessQuery.all, filters: [startsWithOneOf(SPATIAL_CELL_FIELD, [vancouverPrefix])], bound: pageBound(10) }),
				),
			);
			expect(pubFilteredPrivate.vertices).toEqual([]);
			expect(pubFilteredPrivate.total).toBe(0);

			// Filtering a shared cell returns only the unrestricted records in that cell, never the confidential one.
			const pubFilteredShared = await asCaller([readAction(Access.unrestricted)], () =>
				store.readRecords(
					GraphQuerySchema.parse({ label: PLACE, accessLevel: AccessQuery.all, filters: [startsWithOneOf(SPATIAL_CELL_FIELD, [torontoCell])], bound: pageBound(10) }),
				),
			);
			expect(pubFilteredShared.vertices.map((v) => v.id).sort()).toEqual(["pub-1", "pub-2"]);

			// Sorting by the derived spatialCell index key is refused on every store.
			await expect(
				asCaller([readAction(Access.unrestricted)], () =>
					store.readRecords(GraphQuerySchema.parse({ label: PLACE, accessLevel: AccessQuery.all, sortBy: SPATIAL_CELL_FIELD, bound: pageBound(10) })),
				),
			).rejects.toThrow(SPATIAL_CELL_FIELD);
		});

		it("excludes a place that was confidential before a cutoff and widened to unrestricted later when querying that earlier window by access", async () => {
			const store = await make(SPATIAL_DOMAINS);
			const torontoBox = boxCoveringCondition({ south: 43.6, north: 43.7, west: -79.45, east: -79.35 });
			const torontoCell = cellKeyOf(43.6532, -79.3832).slice(0, 4);

			await asCaller([EVERY_ACTION], async () => {
				await store.create(placeNode("pub-before", "Already Unrestricted", 43.6532, -79.3832, Access.unrestricted));
				await store.create(placeNode("widened-later", "Confidential Then Unrestricted", 43.654, -79.384, Access.confidential));
			});
			const waitNextMs = (after: number): number => {
				while (Date.now() <= after) {
					// Advance past the write's millisecond without a timer wait.
				}
				return Date.now();
			};
			const cutoff = new Date(waitNextMs(Date.now())).toISOString();
			waitNextMs(Date.parse(cutoff));
			await asCaller([EVERY_ACTION], async () => {
				await store.merge({ "@type": PLACE, id: "widened-later", accessLevel: Access.unrestricted });
			});

			const earlierWindow = { by: WINDOW_BY.accessed, to: cutoff };
			const earlierDensity = await asCaller([readAction(Access.unrestricted)], () =>
				store.density({ label: PLACE, groupBy: SPATIAL_CELL_FIELD, prefixLength: 4, accessLevel: AccessQuery.all, window: earlierWindow }),
			);
			expect(earlierDensity.buckets).toEqual([{ [torontoCell]: 1 }]);

			const earlierBox = await asCaller([readAction(Access.unrestricted)], () =>
				store.readRecords(GraphQuerySchema.parse({ label: PLACE, accessLevel: AccessQuery.all, filters: [torontoBox], window: earlierWindow, bound: pageBound(10) })),
			);
			expect(earlierBox.vertices.map((vertex) => vertex.id)).toEqual(["pub-before"]);

			const currentDensity = await asCaller([readAction(Access.unrestricted)], () =>
				store.density({ label: PLACE, groupBy: SPATIAL_CELL_FIELD, prefixLength: 4, accessLevel: AccessQuery.all }),
			);
			expect(currentDensity.buckets).toEqual([{ [torontoCell]: 2 }]);

			const currentBox = await asCaller([readAction(Access.unrestricted)], () =>
				store.readRecords(GraphQuerySchema.parse({ label: PLACE, accessLevel: AccessQuery.all, filters: [torontoBox], bound: pageBound(10) })),
			);
			expect(currentBox.vertices.map((vertex) => vertex.id).sort()).toEqual(["pub-before", "widened-later"]);
		});

		it("treats an unrestricted record linked to a private Place as unplaced for an unrestricted caller, and places a confidential note at a public Place for a confidential caller", async () => {
			const store = await make(SPATIAL_DOMAINS);
			await asCaller([EVERY_ACTION], async () => {
				await store.create(placeNode("secret-home", "Secret Home", 43.7, -79.4, Access.confidential));
				await store.create(placeNode("public-hall", "City Hall", 43.6534, -79.3839, Access.unrestricted));
				await store.create({
					"@type": NOTE,
					id: "n-priv",
					name: "Unrestricted note at private place",
					contentLocation: referenceTo(PLACE, "secret-home"),
					accessLevel: Access.unrestricted,
					generatedAtTime: GENERATED_AT,
				});
				await store.create({
					"@type": NOTE,
					id: "n-pub",
					name: "Unrestricted note at public place",
					contentLocation: referenceTo(PLACE, "public-hall"),
					accessLevel: Access.unrestricted,
					generatedAtTime: GENERATED_AT,
				});
				await store.create({
					"@type": NOTE,
					id: "n-private-at-public",
					name: "Confidential note at public place",
					contentLocation: referenceTo(PLACE, "public-hall"),
					accessLevel: Access.confidential,
					generatedAtTime: GENERATED_AT,
				});
			});

			const declarations = readDeclarationsOf(SPATIAL_DOMAINS);
			const noteDecl = declarations.of(NOTE);
			if (noteDecl === undefined) throw new Error("expected SpatialNote declaration");

			await asCaller([readAction(Access.unrestricted)], async () => {
				const page = await store.readRecords(GraphQuerySchema.parse({ label: NOTE, accessLevel: AccessQuery.all, bound: pageBound(10) }));
				const privNote = page.vertices.find((v) => v.id === "n-priv");
				const pubNote = page.vertices.find((v) => v.id === "n-pub");
				expect(privNote).toBeDefined();
				expect(pubNote).toBeDefined();

				const privPos = await resolvedPositionOf(store, privNote as Record<string, unknown>, noteDecl, declarations);
				expect(privPos).toEqual({ placed: false });
				expect(JSON.stringify(privPos)).not.toContain("secret-home");
				expect(JSON.stringify(privPos)).not.toContain("Secret Home");

				const pubPos = await resolvedPositionOf(store, pubNote as Record<string, unknown>, noteDecl, declarations);
				expect(pubPos).toEqual({ placed: true, latitude: 43.6534, longitude: -79.3839, cellKey: cellKeyOf(43.6534, -79.3839) });
			});

			await asCaller([readAction(Access.confidential)], async () => {
				const page = await store.readRecords(GraphQuerySchema.parse({ label: NOTE, named: ["n-private-at-public"], accessLevel: AccessQuery.all, bound: pageBound(1) }));
				const privateNote = page.vertices[0];
				expect(privateNote).toBeDefined();
				const pos = await resolvedPositionOf(store, privateNote as Record<string, unknown>, noteDecl, declarations);
				expect(pos).toEqual({ placed: true, latitude: 43.6534, longitude: -79.3839, cellKey: cellKeyOf(43.6534, -79.3839) });
			});
		});

		it("normalizes geo:lat and geo:long aliases on write into canonical latitude and longitude", async () => {
			const store = await make(SPATIAL_DOMAINS);
			await store.create({
				"@type": PLACE,
				id: "geo-alias",
				name: "Alias Point",
				[GEO_LAT]: 43.6532,
				[GEO_LONG]: -79.3832,
				accessLevel: Access.unrestricted,
				generatedAtTime: GENERATED_AT,
			});

			const page = await store.readRecords(
				GraphQuerySchema.parse({
					label: PLACE,
					accessLevel: AccessQuery.all,
					filters: [boxCoveringCondition({ south: 43.6, north: 43.7, west: -79.45, east: -79.35 })],
					bound: pageBound(10),
				}),
			);
			expect(page.vertices).toHaveLength(1);
			const [stored] = page.vertices;
			expect(stored?.latitude).toBe(43.6532);
			expect(stored?.longitude).toBe(-79.3832);
			expect(GEO_LAT in (stored ?? {})).toBe(false);
			expect(GEO_LONG in (stored ?? {})).toBe(false);

			const density = await store.density({ label: PLACE, groupBy: SPATIAL_CELL_FIELD, prefixLength: 4, accessLevel: AccessQuery.all });
			expect(density.buckets).toEqual([{ [cellKeyOf(43.6532, -79.3832).slice(0, 4)]: 1 }]);
		});

		it("refuses out-of-range coordinates, derived spatialCell writes, and oversized prefix queries", async () => {
			const store = await make(SPATIAL_DOMAINS);
			await expect(store.create(placeNode("bad-lat", "Off earth", 999, 0, Access.unrestricted))).rejects.toMatchObject({ name: CAUSED_REFUSAL });
			await expect(store.create(placeNode("bad-lon", "Off meridian", 0, -181, Access.unrestricted))).rejects.toMatchObject({ name: CAUSED_REFUSAL });
			await expect(store.create({ ...placeNode("bad-place", "Forged", 43.65, -79.38, Access.unrestricted), [SPATIAL_CELL_FIELD]: "dpz83" })).rejects.toMatchObject({
				name: CAUSED_REFUSAL,
			});

			const tooMany = Array.from({ length: MAX_BOX_CELLS + 1 }, (_, i) => String(i).slice(0, MAX_CELL_PRECISION));
			expect(
				GraphQuerySchema.safeParse({ label: PLACE, accessLevel: Access.unrestricted, filters: [startsWithOneOf(SPATIAL_CELL_FIELD, tooMany)], bound: pageBound(5) }).success,
			).toBe(false);
			const manyIn = Array.from({ length: 300 }, (_, i) => `id-${i}`);
			expect(GraphQuerySchema.safeParse({ label: PLACE, accessLevel: Access.unrestricted, filters: [holdsOneOf("id", manyIn)], bound: pageBound(5) }).success).toBe(true);
			expect(DensityQuerySchema.safeParse({ label: PLACE, groupBy: SPATIAL_CELL_FIELD, prefixLength: MAX_CELL_PRECISION + 1, accessLevel: Access.unrestricted }).success).toBe(
				false,
			);
		});
	});
}
