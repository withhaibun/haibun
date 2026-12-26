/**
 * Pure derivations for WGS84 positions and hierarchical cell keys (standard base32 geohash).
 * A cell key is an index value derived from `schema:latitude` and `schema:longitude`; no record states it directly.
 * Shorter prefixes name larger cells, and a box across the 180th meridian compiles to one multi-prefix `startsWith` condition.
 */
import { getRelRange, LinkRelations, REL_RANGE } from "../../domains/link-relations.js";
import { expandedIri, SPATIAL_PREDICATE_TERMS } from "../../domains/vocabularies.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { refusalError } from "../../transport/domains/rpc-wire.js";
import { coordinateFieldsOf, SPATIAL_CELL_FIELD } from "../../domains/query-surface.js";
import type { TReadDeclaration } from "./read-records.js";
import { MAX_BOX_CELLS, MAX_CELL_PRECISION, startsWithOneOf, type TSearchCondition } from "../../steps/domains/quad-types.js";

/** Default maximum number of whole-cell prefixes covering a geographic box. */
const DEFAULT_MAX_BOX_CELLS = 32;

const GEOHASH_ALPHABET = "0123456789bcdefghjkmnpqrstuvwxyz";
const GEOHASH_BITS = [16, 8, 4, 2, 1] as const;

const LAT_MIN = -90;
const LAT_MAX = 90;
const LON_MIN = -180;
const LON_MAX = 180;

/** Canonicalizes longitude `180` to `-180` so the 180th meridian holds a single value in fields and cell keys. */
const canonicalLongitude = (lon: number): number => (lon === LON_MAX ? LON_MIN : lon);

/** Bounding box in WGS84 degrees. `west > east` crosses the 180th meridian. */
export type TGeoBox = { readonly south: number; readonly north: number; readonly west: number; readonly east: number };

/** A decoded WGS84 position and its derived cell key. */
export type TPosition = { readonly latitude: number; readonly longitude: number; readonly cellKey: string };

/** A record with a coarser place: the fields it keeps, the declared relations it leaves out, and the cell that stands for its place. */
export type TCoarserPlace = {
	readonly record: Record<string, unknown>;
	readonly leftOut: readonly string[];
	readonly cellKey: string | undefined;
	readonly bounds: TGeoBox | undefined;
};

/** Compact IRIs, expanded IRIs, and canonical `LinkRelations` names for every term in `SPATIAL_PREDICATE_TERMS`,
 *  so adding a term there strips all spellings and any mapped field. */
const SPATIAL_PREDICATE_SET: ReadonlySet<string> = (() => {
	const set = new Set<string>(SPATIAL_PREDICATE_TERMS.flatMap((term) => [term, expandedIri(term) ?? term]));
	for (const entry of Object.values(LinkRelations)) {
		if (set.has(entry.uri) || set.has(expandedIri(entry.uri) ?? entry.uri)) set.add(entry.rel);
	}
	return set;
})();

/** Whether `term`, a relation's name or an IRI in either form, states a place. */
const statesPlace = (term: string): boolean => SPATIAL_PREDICATE_SET.has(term) || SPATIAL_PREDICATE_SET.has(expandedIri(term) ?? term);

/** The relation that each alias of a coordinate, as a compact or an expanded IRI, is read into. */
const GEO_ALIASES: Readonly<Record<string, string>> = Object.fromEntries(
	[LinkRelations.LATITUDE, LinkRelations.LONGITUDE].flatMap(({ rel, aliases }) => aliases.flatMap((alias) => [alias, expandedIri(alias) ?? alias]).map((term) => [term, rel])),
);

/** The most characters of a coarser place's cell: about 0.6 by 1.2 km at the equator, which holds a neighbourhood and not an address. */
export const MAX_COARSER_PRECISION = 6;

function assertCoordinate(value: number, min: number, max: number, name: string): number {
	if (!Number.isFinite(value) || value < min || value > max) {
		throw refusalError(
			fieldRefusal(name, "out-of-range"),
			`spatial coordinate ${name} must be a finite number between ${min} and ${max}, received ${String(value)}. Supply a WGS84 coordinate in [${min}, ${max}]`,
		);
	}
	return value;
}

function assertPrecision(precision: number, max: number, field = "precision"): number {
	if (!Number.isInteger(precision) || precision < 1 || precision > max) {
		throw refusalError(
			fieldRefusal(field, "out-of-range"),
			`cell precision must be an integer between 1 and ${max}, received ${String(precision)}. Supply an integer in [1, ${max}]`,
		);
	}
	return precision;
}

/** Encodes a WGS84 `(latitude, longitude)` pair into a hierarchical base32 geohash cell key.
 *  Longitude `180` maps to `-180` so the 180th meridian maps to a single cell. */
export function cellKeyOf(latitude: number, longitude: number, precision = MAX_CELL_PRECISION): string {
	const lat = assertCoordinate(latitude, LAT_MIN, LAT_MAX, "latitude");
	const lon = canonicalLongitude(assertCoordinate(longitude, LON_MIN, LON_MAX, "longitude"));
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

/** Whether `value` is a node, or a list that holds one, which can state a place of its own. */
const holdsNode = (value: unknown): boolean => [value].flat().some((item) => typeof item === "object" && item !== null);

/** Projects `fields`, as a read of the caller returned them, to the place cell of `precision` characters. The record keeps each literal that its type declares by a relation that states no place. It leaves
 *  out the id and each address, which can name the exact record or state the place, each content, whose form can state one, and each field that its type doesn't declare, since nothing states what it means.
 *  A literal that a person wrote, such as a name, is kept as written, so the caller shows it to the person before sharing it. */
export function projectCoarserPlace(
	fields: Readonly<Record<string, unknown>>,
	declaration: Pick<TReadDeclaration, "id" | "rels" | "surface"> | undefined,
	precision: number,
): TCoarserPlace {
	assertPrecision(precision, MAX_COARSER_PRECISION);
	const record: Record<string, unknown> = {};
	const leftOut = new Set<string>();
	const keeps = (rel: string): boolean => getRelRange(rel) === REL_RANGE.literal && rel !== LinkRelations.IDENTIFIER.rel && rel !== LinkRelations.CONTENT.rel && !statesPlace(rel);
	for (const [key, value] of Object.entries(fields)) {
		const rels = [declaration?.rels?.[key], declaration?.surface.rels[key]].filter((rel) => rel !== undefined);
		if (rels.length > 0 && key !== declaration?.id && !holdsNode(value) && rels.every(keeps)) record[key] = value;
		else for (const rel of rels) leftOut.add(rel);
	}
	const cellKey = positionFromFields(normalizeGeoFields(fields, declaration?.rels), declaration?.rels)?.cellKey.slice(0, precision);
	return { record, leftOut: [...leftOut].sort(), cellKey, bounds: cellKey === undefined ? undefined : cellBoundsOf(cellKey) };
}

/** Decodes a base32 geohash cell key back into its WGS84 bounding box. */
export function cellBoundsOf(cellKey: string): TGeoBox {
	if (cellKey.length === 0) {
		throw refusalError(fieldRefusal(SPATIAL_CELL_FIELD, "empty"), "cell key must not be empty. Supply a non-empty base32 geohash cell key");
	}
	let latMin = LAT_MIN;
	let latMax = LAT_MAX;
	let lonMin = LON_MIN;
	let lonMax = LON_MAX;
	let isEven = true;

	for (const char of cellKey) {
		const idx = GEOHASH_ALPHABET.indexOf(char);
		if (idx < 0) {
			throw refusalError(
				fieldRefusal(SPATIAL_CELL_FIELD, "invalid-character"),
				`invalid character "${char}" in cell key "${cellKey}". Use characters from the base32 geohash alphabet`,
			);
		}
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
	if (box.south > box.north) {
		throw refusalError(fieldRefusal("box", "inverted-latitude"), `bounding box south (${box.south}) must not exceed north (${box.north}). Swap south and north`);
	}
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

/** Splits `box` into its one or two non-wrapping WGS84 parts, separating the 180th meridian when `west > east` or `east === 180` (with `west > -180`). */
function boxParts(box: TGeoBox): readonly TGeoBox[] {
	assertBox(box);
	if (box.west <= box.east) {
		return box.east === LON_MAX && box.west > LON_MIN ? [box, { south: box.south, north: box.north, west: LON_MIN, east: LON_MIN }] : [box];
	}
	return [
		{ south: box.south, north: box.north, west: box.west, east: LON_MAX },
		{ south: box.south, north: box.north, west: LON_MIN, east: box.east },
	];
}

/** Returns a bounded sorted list of whole-cell prefixes covering `box`, splitting across the 180th meridian when `west > east`.
 *  Because whole cells overlap the box edges, a query using only these prefixes may also return records outside `box`. */
export function cellsCoveringBox(box: TGeoBox, options?: { readonly maxCells?: number; readonly precision?: number }): string[] {
	const parts = boxParts(box);
	const maxCells = options?.maxCells ?? DEFAULT_MAX_BOX_CELLS;
	if (!Number.isInteger(maxCells) || maxCells < 1 || maxCells > MAX_BOX_CELLS) {
		throw refusalError(
			fieldRefusal("maxCells", "out-of-range"),
			`maxCells must be an integer between 1 and ${MAX_BOX_CELLS}, received ${String(maxCells)}. Supply an integer in [1, ${MAX_BOX_CELLS}]`,
		);
	}
	const precision = assertPrecision(options?.precision ?? 6, MAX_CELL_PRECISION);
	const cells = expandOverlapping(parts, precision, maxCells);
	if (cells === undefined || cells.length === 0) {
		throw refusalError(
			fieldRefusal("maxCells", "insufficient-cells"),
			`cannot cover bounding box within maxCells=${maxCells}. Raise maxCells up to ${MAX_BOX_CELLS} or narrow the box`,
		);
	}
	return [...new Set(cells)].sort();
}

/** Compiles the index covering-cell condition for `box`. Because whole cells overlap the box boundaries, this condition
 *  may match records outside `box`; pair it with `exactBoxConditions` or `inBox` whenever exact membership is required. */
export function boxCoveringCondition(box: TGeoBox, options?: { readonly maxCells?: number; readonly precision?: number }): TSearchCondition {
	return startsWithOneOf(SPATIAL_CELL_FIELD, cellsCoveringBox(box, options));
}

/** Returns the covering-cell index condition together with exact latitude and longitude conditions for every box,
 *  using `outside` for wrapping boxes (`west > east`) and boxes whose east edge is `180` (with `west > -180`).
 *  Refuses when `rels` does not declare both `schema:latitude` and `schema:longitude`. */
export function exactBoxConditions(
	box: TGeoBox,
	rels: Readonly<Record<string, string>>,
	options?: { readonly maxCells?: number; readonly precision?: number },
): TSearchCondition[] {
	const coords = coordinateFieldsOf(rels);
	if (coords === undefined) {
		throw refusalError(fieldRefusal(SPATIAL_CELL_FIELD, "undeclared-coordinates"), "exactBoxConditions requires a type declaring both schema:latitude and schema:longitude");
	}
	const parts = boxParts(box);
	const covering = boxCoveringCondition(box, options);
	const [first, second] = parts;
	const lonCondition: TSearchCondition =
		second !== undefined && first !== undefined
			? { predicate: coords.lonField, operator: "outside", value: String(second.east), value2: String(first.west) }
			: { predicate: coords.lonField, operator: "between", value: String(box.west), value2: String(box.east) };
	return [covering, { predicate: coords.latField, operator: "between", value: String(box.south), value2: String(box.north) }, lonCondition];
}

function finiteNumber(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string" && value.trim() !== "") {
		const parsed = Number(value);
		if (Number.isFinite(parsed)) return parsed;
	}
	return undefined;
}

/** Normalizes `geo:lat` and `geo:long` aliases (compact or expanded IRIs) into the type's declared `schema:latitude` and `schema:longitude` fields,
 *  and holds longitude `180` as `-180` so the 180th meridian has a single value.
 *  When a type does not declare both canonical coordinate relations, alias fields are left untouched. Conflicting or non-numeric values are refused by the names of their fields, without the values, which a reader of the record's coarser place may not read. */
export function normalizeGeoFields(fields: Readonly<Record<string, unknown>>, rels?: Readonly<Record<string, string>>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	const coords = coordinateFieldsOf(rels);
	const targetFor = (aliasRel: string): string | undefined =>
		coords === undefined ? undefined : aliasRel === LinkRelations.LATITUDE.rel ? coords.latField : aliasRel === LinkRelations.LONGITUDE.rel ? coords.lonField : undefined;
	for (const [key, value] of Object.entries(fields)) {
		const aliasRel = GEO_ALIASES[key];
		if (aliasRel === undefined) {
			if (coords !== undefined && key === coords.lonField) {
				const num = finiteNumber(value);
				out[key] = num === LON_MAX ? LON_MIN : value;
			} else {
				out[key] = value;
			}
			continue;
		}
		const target = targetFor(aliasRel);
		if (target === undefined) {
			out[key] = value;
			continue;
		}
		const rawIncoming = finiteNumber(value);
		if (rawIncoming === undefined) {
			throw refusalError(fieldRefusal(key, "invalid-coordinate"), `the coordinate "${key}" isn't a finite number. Supply a finite WGS84 number`);
		}
		const incoming = aliasRel === LinkRelations.LONGITUDE.rel ? canonicalLongitude(rawIncoming) : rawIncoming;
		const rawExisting = out[target] === undefined ? finiteNumber(fields[target]) : finiteNumber(out[target]);
		const existing = rawExisting !== undefined && aliasRel === LinkRelations.LONGITUDE.rel ? canonicalLongitude(rawExisting) : rawExisting;
		if (existing !== undefined && existing !== incoming) {
			throw refusalError(fieldRefusal(target, "conflicting-coordinate"), `"${target}" and its alias "${key}" state different coordinates. Remove the alias or match the values`);
		}
		out[target] = incoming;
	}
	return out;
}

/** Validates any declared `schema:latitude` and `schema:longitude` fields present on `fields`, refusing non-numeric or out-of-range WGS84 values. */
export function validateCoordinates(fields: Readonly<Record<string, unknown>>, rels: Readonly<Record<string, string>> | undefined, label: string): void {
	const coords = coordinateFieldsOf(rels);
	if (coords === undefined) return;
	const checks: readonly (readonly [string, number, number, string])[] = [
		[coords.latField, LAT_MIN, LAT_MAX, "latitude"],
		[coords.lonField, LON_MIN, LON_MAX, "longitude"],
	];
	for (const [field, min, max, axis] of checks) {
		const raw = fields[field];
		if (raw === undefined || raw === null) continue;
		const value = finiteNumber(raw);
		if (value === undefined || value < min || value > max) {
			throw refusalError(
				fieldRefusal(field, "out-of-range"),
				`${label}'s ${field} (${axis}) must be a finite number between ${min} and ${max}, received ${String(raw)}. Supply a WGS84 ${axis} in [${min}, ${max}]`,
			);
		}
	}
}

/** Extracts a validated WGS84 position and derived cell key from `fields` using the type's declared property rels.
 *  Returns undefined when the type does not declare both `schema:latitude` and `schema:longitude`. */
export function positionFromFields(fields: Readonly<Record<string, unknown>>, rels?: Readonly<Record<string, string>>): TPosition | undefined {
	const mapped = coordinateFieldsOf(rels);
	if (mapped === undefined) return undefined;
	const lat = finiteNumber(fields[mapped.latField]);
	const rawLon = finiteNumber(fields[mapped.lonField]);
	if (lat === undefined || rawLon === undefined) return undefined;
	if (lat < LAT_MIN || lat > LAT_MAX || rawLon < LON_MIN || rawLon > LON_MAX) return undefined;
	const lon = canonicalLongitude(rawLon);
	return { latitude: lat, longitude: lon, cellKey: cellKeyOf(lat, lon) };
}
