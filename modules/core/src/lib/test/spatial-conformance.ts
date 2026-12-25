/**
 * Reusable conformance tests for spatial cell keys, multi-prefix box filters, cell-prefix density counts, and privacy of
 * private places (direct and via edges). Every store backend runs this same specification.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Access, ACCESS_BROADEST_FIRST, AccessQuery, LinkRelations, PersistedVertexSchema, type TRegisteredDomain } from "../domains/resources.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { declareDomain } from "../domains/declared-at.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { GraphQuerySchema, pageBound } from "../steps/domains/quad-types.js";
import type { IQuadStore } from "../steps/ports.js";
import { referenceTo } from "../records/domains/unit.js";
import { SPATIAL_CELL_FIELD, boxCondition, cellKeyOf } from "../records/derivations/spatial-cell.js";
import { GEO_LAT, GEO_LONG } from "../domains/vocabularies.js";
import { readDeclarationsOf } from "../records/derivations/read-records.js";
import { resolvedPositionOf } from "../records/pipelines/record-position.js";
import { WRITER_DEFINITIONS } from "./declared-types.js";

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

export function runSpatialConformance(name: string, make: (domains: Record<string, TRegisteredDomain>) => Promise<IQuadStore>): void {
	describe(`spatial conformance (${name})`, () => {
		it("filters boxes across the 180th meridian using one multi-prefix startsWith condition", async () => {
			const store = await make(SPATIAL_DOMAINS);
			await store.create(placeNode("fiji-e", "Suva", -18.14, 178.44, Access.public));
			await store.create(placeNode("fiji-w", "Taveuni", -16.82, -179.96, Access.public));
			await store.create(placeNode("toronto", "Toronto", 43.65, -79.38, Access.public));

			const box = { south: -20, north: -15, west: 175, east: -175 };
			const page = await store.readRecords(GraphQuerySchema.parse({ label: PLACE, accessLevel: Access.public, filters: [boxCondition(box)], bound: pageBound(10) }));
			expect(page.vertices.map((vertex) => vertex.id).sort()).toEqual(["fiji-e", "fiji-w"]);
		});

		it("groups density counts by cell-key prefix and isolates private records from public and opened readers", async () => {
			const store = await make(SPATIAL_DOMAINS);
			await store.create(placeNode("pub-1", "Public A", 43.6532, -79.3832, Access.public));
			await store.create(placeNode("pub-2", "Public B", 43.654, -79.384, Access.public));
			await store.create(placeNode("open-1", "Opened C", 45.5017, -73.5673, Access.opened));
			await store.create(placeNode("priv-1", "Private Home", 43.6532, -79.3832, Access.private));

			const cell = cellKeyOf(43.6532, -79.3832).slice(0, 4);
			const pubDensity = await store.density({ label: PLACE, groupBy: SPATIAL_CELL_FIELD, prefixLength: 4, accessLevel: Access.public });
			expect(pubDensity.buckets).toEqual([{ [cell]: 2 }]);

			const openDensity = await store.density({ label: PLACE, groupBy: SPATIAL_CELL_FIELD, prefixLength: 4, accessLevel: Access.opened });
			expect(openDensity.buckets).toEqual([{ [cellKeyOf(45.5017, -73.5673).slice(0, 4)]: 1 }]);

			const allDensity = await store.density({ label: PLACE, groupBy: SPATIAL_CELL_FIELD, prefixLength: 4, accessLevel: AccessQuery.all });
			expect(allDensity.buckets).toEqual([{ [cell]: 3, [cellKeyOf(45.5017, -73.5673).slice(0, 4)]: 1 }]);
		});

		it("treats a public record linked to a private Place as unplaced without naming the private Place", async () => {
			const store = await make(SPATIAL_DOMAINS);
			await store.create(placeNode("secret-home", "Secret Home", 43.7, -79.4, Access.private));
			await store.create(placeNode("public-hall", "City Hall", 43.6534, -79.3839, Access.public));
			await store.create({
				"@type": NOTE,
				id: "n-priv",
				name: "Public note at private place",
				contentLocation: referenceTo(PLACE, "secret-home"),
				accessLevel: Access.public,
				generatedAtTime: GENERATED_AT,
			});
			await store.create({
				"@type": NOTE,
				id: "n-pub",
				name: "Public note at public place",
				contentLocation: referenceTo(PLACE, "public-hall"),
				accessLevel: Access.public,
				generatedAtTime: GENERATED_AT,
			});

			const declarations = readDeclarationsOf(SPATIAL_DOMAINS);
			const noteDecl = declarations.of(NOTE);
			if (noteDecl === undefined) throw new Error("expected SpatialNote declaration");

			const page = await store.readRecords(GraphQuerySchema.parse({ label: NOTE, accessLevel: Access.public, bound: pageBound(10) }));
			const privNote = page.vertices.find((v) => v.id === "n-priv");
			const pubNote = page.vertices.find((v) => v.id === "n-pub");
			expect(privNote).toBeDefined();
			expect(pubNote).toBeDefined();

			const privPos = await resolvedPositionOf(store, privNote as Record<string, unknown>, noteDecl, Access.public, declarations);
			expect(privPos).toEqual({ placed: false });
			expect(JSON.stringify(privPos)).not.toContain("secret-home");
			expect(JSON.stringify(privPos)).not.toContain("Secret Home");

			const pubPos = await resolvedPositionOf(store, pubNote as Record<string, unknown>, noteDecl, Access.public, declarations);
			expect(pubPos).toEqual({ placed: true, latitude: 43.6534, longitude: -79.3839, cellKey: cellKeyOf(43.6534, -79.3839) });
		});

		it("normalizes geo:lat and geo:long aliases on write into canonical latitude and longitude", async () => {
			const store = await make(SPATIAL_DOMAINS);
			await store.create({
				"@type": PLACE,
				id: "geo-alias",
				name: "Alias Point",
				[GEO_LAT]: 43.6532,
				[GEO_LONG]: -79.3832,
				accessLevel: Access.public,
				generatedAtTime: GENERATED_AT,
			});

			const page = await store.readRecords(
				GraphQuerySchema.parse({
					label: PLACE,
					accessLevel: Access.public,
					filters: [boxCondition({ south: 43.6, north: 43.7, west: -79.45, east: -79.35 })],
					bound: pageBound(10),
				}),
			);
			expect(page.vertices).toHaveLength(1);
			const [stored] = page.vertices;
			expect(stored?.latitude).toBe(43.6532);
			expect(stored?.longitude).toBe(-79.3832);
			expect(GEO_LAT in (stored ?? {})).toBe(false);
			expect(GEO_LONG in (stored ?? {})).toBe(false);

			const density = await store.density({ label: PLACE, groupBy: SPATIAL_CELL_FIELD, prefixLength: 4, accessLevel: Access.public });
			expect(density.buckets).toEqual([{ [cellKeyOf(43.6532, -79.3832).slice(0, 4)]: 1 }]);
		});

		it("refuses a write that states the derived spatialCell index field directly", async () => {
			const store = await make(SPATIAL_DOMAINS);
			await expect(store.create({ ...placeNode("bad-place", "Forged", 43.65, -79.38, Access.public), [SPATIAL_CELL_FIELD]: "dpz83" })).rejects.toThrow(/spatialCell/);
		});
	});
}
