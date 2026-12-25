/**
 * Pure derivations for WGS84 positions and hierarchical cell keys (standard base32 geohash).
 * A cell key is an index value derived from `schema:latitude` and `schema:longitude`; no record states it directly.
 * Shorter prefixes name larger cells, and a box across the 180th meridian compiles to one multi-prefix `startsWith` condition.
 */
import { LinkRelations } from "../../domains/link-relations.js";
import { GEO_LAT, GEO_LONG, NAMESPACE } from "../../domains/vocabularies.js";
import { startsWithOneOf, type TSearchCondition } from "../../steps/domains/quad-types.js";

/** The derived index field name that holds a record's cell key. No record write may state this field directly. */
export const SPATIAL_CELL_FIELD = "spatialCell";

/** Maximum geohash cell precision derived for stored positions (sub-centimetre). */
const MAX_CELL_PRECISION = 12;

/** Default maximum number of whole-cell prefixes covering a geographic box. */
const DEFAULT_MAX_BOX_CELLS = 32;

const GEOHASH_ALPHABET = "0123456789bcdefghjkmnpqrstuvwxyz";
const GEOHASH_BITS = [16, 8, 4, 2, 1] as const;

const LAT_MIN = -90;
const LAT_MAX = 90;
const LON_MIN = -180;
const LON_MAX = 180;

/** Bounding box in WGS84 degrees. `west > east` crosses the 180th meridian. */
export type TGeoBox = { readonly south: number; readonly north: number; readonly west: number; readonly east: number };

/** A decoded WGS84 position and its derived cell key. */
export type TPosition = { readonly latitude: number; readonly longitude: number; readonly cellKey: string };

/** Alias predicates normalized into canonical `schema:latitude` and `schema:longitude`. */
const GEO_ALIASES: Readonly<Record<string, string>> = {
	[GEO_LAT]: LinkRelations.LATITUDE.rel,
	[`${NAMESPACE.geo}lat`]: LinkRelations.LATITUDE.rel,
	[GEO_LONG]: LinkRelations.LONGITUDE.rel,
	[`${NAMESPACE.geo}long`]: LinkRelations.LONGITUDE.rel,
};

function assertCoordinate(value: number, min: number, max: number, name: string): number {
	if (!Number.isFinite(value) || value < min || value > max) {
		throw new Error(`spatial coordinate ${name} must be a finite number between ${min} and ${max}, received ${String(value)}`);
	}
	return value;
}

function assertPrecision(precision: number, max: number): number {
	if (!Number.isInteger(precision) || precision < 1 || precision > max) {
		throw new Error(`cell precision must be an integer between 1 and ${max}, received ${String(precision)}`);
	}
	return precision;
}

/** Encodes a WGS84 `(latitude, longitude)` pair into a hierarchical base32 geohash cell key. */
export function cellKeyOf(latitude: number, longitude: number, precision = MAX_CELL_PRECISION): string {
	const lat = assertCoordinate(latitude, LAT_MIN, LAT_MAX, "latitude");
	const lon = assertCoordinate(longitude, LON_MIN, LON_MAX, "longitude");
	const depth = assertPrecision(precision, MAX_CELL_PRECISION);

	let latMin = LAT_MIN;
	let latMax = LAT_MAX;
	let lonMin = LON_MIN;
	let lonMax = LON_MAX;
	let isEven = true;
	let bit = 0;
	let ch = 0;
	let key = "";

	while (key.length < depth) {
		if (isEven) {
			const mid = (lonMin + lonMax) / 2;
			if (lon >= mid) {
				ch |= GEOHASH_BITS[bit] ?? 0;
				lonMin = mid;
			} else {
				lonMax = mid;
			}
		} else {
			const mid = (latMin + latMax) / 2;
			if (lat >= mid) {
				ch |= GEOHASH_BITS[bit] ?? 0;
				latMin = mid;
			} else {
				latMax = mid;
			}
		}
		isEven = !isEven;
		if (bit < 4) {
			bit += 1;
		} else {
			key += GEOHASH_ALPHABET[ch] ?? "";
			bit = 0;
			ch = 0;
		}
	}
	return key;
}

/** Returns a coarser enclosing cell by truncating `cellKey` to `precision` characters. */
export function coarserCellOf(cellKey: string, precision: number): string {
	assertPrecision(precision, cellKey.length);
	return cellKey.slice(0, precision);
}

/** Decodes a base32 geohash cell key back into its WGS84 bounding box. */
export function cellBoundsOf(cellKey: string): TGeoBox {
	if (cellKey.length === 0) throw new Error("cell key must not be empty");
	let latMin = LAT_MIN;
	let latMax = LAT_MAX;
	let lonMin = LON_MIN;
	let lonMax = LON_MAX;
	let isEven = true;

	for (const char of cellKey) {
		const idx = GEOHASH_ALPHABET.indexOf(char);
		if (idx < 0) throw new Error(`invalid character "${char}" in cell key "${cellKey}"`);
		for (const mask of GEOHASH_BITS) {
			if (isEven) {
				const mid = (lonMin + lonMax) / 2;
				if ((idx & mask) !== 0) lonMin = mid;
				else lonMax = mid;
			} else {
				const mid = (latMin + latMax) / 2;
				if ((idx & mask) !== 0) latMin = mid;
				else latMax = mid;
			}
			isEven = !isEven;
		}
	}
	return { south: latMin, north: latMax, west: lonMin, east: lonMax };
}

function assertBox(box: TGeoBox): void {
	assertCoordinate(box.south, LAT_MIN, LAT_MAX, "south");
	assertCoordinate(box.north, LAT_MIN, LAT_MAX, "north");
	assertCoordinate(box.west, LON_MIN, LON_MAX, "west");
	assertCoordinate(box.east, LON_MIN, LON_MAX, "east");
	if (box.south > box.north) throw new Error(`bounding box south (${box.south}) must not exceed north (${box.north})`);
}

function intersects(a: TGeoBox, b: TGeoBox): boolean {
	return a.south <= b.north && a.north >= b.south && a.west <= b.east && a.east >= b.west;
}

function expandOverlapping(target: readonly TGeoBox[], precision: number, maxCells: number): string[] | undefined {
	let frontier: string[] = [...GEOHASH_ALPHABET];
	frontier = frontier.filter((cell) => {
		const bounds = cellBoundsOf(cell);
		return target.some((part) => intersects(bounds, part));
	});
	if (frontier.length > maxCells) return undefined;

	for (let depth = 2; depth <= precision; depth += 1) {
		const next: string[] = [];
		for (const prefix of frontier) {
			for (const ch of GEOHASH_ALPHABET) {
				const child = prefix + ch;
				const bounds = cellBoundsOf(child);
				if (target.some((part) => intersects(bounds, part))) next.push(child);
				if (next.length > maxCells) return frontier;
			}
		}
		frontier = next;
	}
	return frontier;
}

/** Returns a bounded sorted list of whole-cell prefixes covering `box`, splitting across the 180th meridian when `west > east`. */
export function cellsCoveringBox(box: TGeoBox, options?: { readonly maxCells?: number; readonly precision?: number }): string[] {
	assertBox(box);
	const maxCells = options?.maxCells ?? DEFAULT_MAX_BOX_CELLS;
	const precision = assertPrecision(options?.precision ?? 6, MAX_CELL_PRECISION);
	const parts: TGeoBox[] =
		box.west <= box.east
			? [box]
			: [
					{ south: box.south, north: box.north, west: box.west, east: LON_MAX },
					{ south: box.south, north: box.north, west: LON_MIN, east: box.east },
				];
	const cells = expandOverlapping(parts, precision, maxCells);
	if (cells === undefined || cells.length === 0) {
		throw new Error(`cannot cover bounding box within maxCells=${maxCells}`);
	}
	return [...new Set(cells)].sort();
}

/** Compiles a geographic bounding box into a single multi-prefix `startsWith` condition over the derived cell-key field. */
export function boxCondition(box: TGeoBox, options?: { readonly maxCells?: number; readonly precision?: number }): TSearchCondition {
	return startsWithOneOf(SPATIAL_CELL_FIELD, cellsCoveringBox(box, options));
}

function finiteNumber(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string" && value.trim() !== "") {
		const parsed = Number(value);
		if (Number.isFinite(parsed)) return parsed;
	}
	return undefined;
}

/** Normalizes `geo:lat` and `geo:long` aliases (compact or expanded IRIs) into the type's declared `schema:latitude` and `schema:longitude` fields
 *  (defaulting to `latitude` and `longitude`), refusing conflicting values. */
export function normalizeGeoFields(fields: Readonly<Record<string, unknown>>, rels?: Readonly<Record<string, string>>): Record<string, unknown> {
	const mapped = coordinateFieldsOf(rels);
	const targetOf = (canonicalRel: string): string =>
		canonicalRel === LinkRelations.LATITUDE.rel ? (mapped?.latField ?? LinkRelations.LATITUDE.rel) : (mapped?.lonField ?? LinkRelations.LONGITUDE.rel);
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(fields)) {
		const aliasRel = GEO_ALIASES[key];
		if (aliasRel === undefined) {
			out[key] = value;
			continue;
		}
		const target = targetOf(aliasRel);
		const incoming = finiteNumber(value);
		if (incoming === undefined) throw new Error(`invalid coordinate value for "${key}": ${String(value)}`);
		const existing = out[target] === undefined ? finiteNumber(fields[target]) : finiteNumber(out[target]);
		if (existing !== undefined && existing !== incoming) {
			throw new Error(`conflicting coordinate values for "${target}" (${existing}) and alias "${key}" (${incoming})`);
		}
		out[target] = incoming;
	}
	return out;
}

/** Returns the field names holding canonical `schema:latitude` and `schema:longitude`, if the type declares both. */
export function coordinateFieldsOf(rels: Readonly<Record<string, string>> | undefined): { readonly latField: string; readonly lonField: string } | undefined {
	if (rels === undefined) return undefined;
	const latField = Object.entries(rels).find(([, rel]) => rel === LinkRelations.LATITUDE.rel)?.[0];
	const lonField = Object.entries(rels).find(([, rel]) => rel === LinkRelations.LONGITUDE.rel)?.[0];
	return latField !== undefined && lonField !== undefined ? { latField, lonField } : undefined;
}

/** Extracts a validated WGS84 position and derived cell key from `fields` using the type's declared property rels. */
export function positionFromFields(fields: Readonly<Record<string, unknown>>, rels?: Readonly<Record<string, string>>): TPosition | undefined {
	const mapped = coordinateFieldsOf(rels);
	const latField = mapped?.latField ?? LinkRelations.LATITUDE.rel;
	const lonField = mapped?.lonField ?? LinkRelations.LONGITUDE.rel;
	const lat = finiteNumber(fields[latField]);
	const lon = finiteNumber(fields[lonField]);
	if (lat === undefined || lon === undefined) return undefined;
	if (lat < LAT_MIN || lat > LAT_MAX || lon < LON_MIN || lon > LON_MAX) return undefined;
	return { latitude: lat, longitude: lon, cellKey: cellKeyOf(lat, lon) };
}
