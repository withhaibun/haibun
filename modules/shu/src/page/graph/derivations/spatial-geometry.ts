/**
 * Pure parser for geographic area and shape encodings (`geosparql:asWKT` and `schema:box`)
 * into `d3-geo` GeoJSON objects, plus representative centroids via `d3-geo`'s `geoCentroid`.
 * Handles 180th-meridian crossings cleanly and rejects malformed or out-of-range WGS84 values
 * by returning `undefined` (or throwing on explicit assertion helpers) without crashing the scene.
 */
import { geoArea, geoCentroid, type GeoPermissibleObjects } from "d3-geo";

const LAT_MIN = -90;
const LAT_MAX = 90;
const LON_MIN = -180;
const LON_MAX = 180;

/** A parsed WGS84 geometry ready for `d3-geo` clipping and projection. */
export type TParsedGeometry = {
	readonly geojson: GeoPermissibleObjects;
	readonly centroid: { readonly latitude: number; readonly longitude: number };
	readonly kind: "Point" | "LineString" | "Polygon" | "MultiPolygon";
};

const validLatLon = (lon: number, lat: number): boolean => Number.isFinite(lon) && Number.isFinite(lat) && lon >= LON_MIN && lon <= LON_MAX && lat >= LAT_MIN && lat <= LAT_MAX;

/** Parses a space-separated coordinate pair list like `"-79.5 43.6, -79.2 43.6"` into `[lon, lat][]`. */
function parseCoordList(raw: string): [number, number][] | undefined {
	const parts = raw
		.split(",")
		.map((part) => part.trim())
		.filter((part) => part.length > 0);
	if (parts.length === 0) return undefined;
	const coords: [number, number][] = [];
	for (const part of parts) {
		const nums = part.split(/\s+/).map(Number);
		const [lon, lat] = nums;
		if (nums.length < 2 || lon === undefined || lat === undefined || !validLatLon(lon, lat)) return undefined;
		coords.push([lon, lat]);
	}
	return coords;
}

/** Splits top-level comma-separated groups honoring balanced parentheses. */
function splitTopLevelGroups(body: string): string[] {
	const groups: string[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < body.length; i += 1) {
		const ch = body[i];
		if (ch === "(") depth += 1;
		else if (ch === ")") depth -= 1;
		else if (ch === "," && depth === 0) {
			groups.push(body.slice(start, i).trim());
			start = i + 1;
		}
		if (depth < 0) return [];
	}
	if (depth !== 0) return [];
	const tail = body.slice(start).trim();
	if (tail.length > 0) groups.push(tail);
	return groups;
}

function unwrapParens(raw: string): string | undefined {
	const trimmed = raw.trim();
	if (!trimmed.startsWith("(") || !trimmed.endsWith(")")) return undefined;
	return trimmed.slice(1, -1).trim();
}

function ensureClosedRing(ring: [number, number][]): [number, number][] | undefined {
	if (ring.length < 3) return undefined;
	const first = ring[0];
	const last = ring[ring.length - 1];
	if (first === undefined || last === undefined) return undefined;
	if (first[0] !== last[0] || first[1] !== last[1]) return [...ring, [first[0], first[1]]];
	return ring.length >= 4 ? ring : undefined;
}

function parsePolygonRings(inner: string): [number, number][][] | undefined {
	const ringTexts = splitTopLevelGroups(inner);
	if (ringTexts.length === 0) return undefined;
	const rings: [number, number][][] = [];
	for (const text of ringTexts) {
		const unwrapped = unwrapParens(text);
		if (unwrapped === undefined) return undefined;
		const coords = parseCoordList(unwrapped);
		if (coords === undefined) return undefined;
		const closed = ensureClosedRing(coords);
		if (closed === undefined) return undefined;
		rings.push(closed);
	}
	return rings;
}

/** Ensures polygon rings follow D3's clockwise spherical winding order so regions never invert to their antipode. */
function orientRingList(rings: readonly [number, number][][]): [number, number][][] {
	return rings.map((ring) => [...ring].reverse());
}

function orientForD3(geojson: GeoPermissibleObjects): GeoPermissibleObjects {
	if (geojson.type === "Polygon" && geoArea(geojson) > 2 * Math.PI) {
		return { type: "Polygon", coordinates: orientRingList(geojson.coordinates as [number, number][][]) };
	}
	if (geojson.type === "MultiPolygon" && geoArea(geojson) > 2 * Math.PI) {
		return { type: "MultiPolygon", coordinates: (geojson.coordinates as [number, number][][][]).map((poly) => orientRingList(poly)) };
	}
	return geojson;
}

function buildParsed(geojson: GeoPermissibleObjects, kind: TParsedGeometry["kind"]): TParsedGeometry | undefined {
	const oriented = orientForD3(geojson);
	const [lon, lat] = geoCentroid(oriented);
	if (!validLatLon(lon, lat)) return undefined;
	return { geojson: oriented, kind, centroid: { latitude: lat, longitude: lon } };
}

/** Parses a `geosparql:asWKT` literal (optional CRS prefix stripped) into a GeoJSON object and `d3-geo` centroid. */
export function parseWktGeometry(raw: unknown): TParsedGeometry | undefined {
	if (typeof raw !== "string") return undefined;
	const withoutCrs = raw.replace(/^\s*<[^>]+>\s+/, "").trim();
	const match = /^(POINT|LINESTRING|POLYGON|MULTIPOLYGON)\s*(?:\([\s\S]*\))$/i.exec(withoutCrs);
	if (!match) return undefined;
	const kindToken = (match[1] ?? "").toUpperCase();
	const openIdx = withoutCrs.indexOf("(");
	const inner = unwrapParens(withoutCrs.slice(openIdx));
	if (inner === undefined) return undefined;

	if (kindToken === "POINT") {
		const coords = parseCoordList(inner);
		const [pt] = coords ?? [];
		if (coords?.length !== 1 || pt === undefined) return undefined;
		return buildParsed({ type: "Point", coordinates: pt }, "Point");
	}
	if (kindToken === "LINESTRING") {
		const coords = parseCoordList(inner);
		if (coords === undefined || coords.length < 2) return undefined;
		return buildParsed({ type: "LineString", coordinates: coords }, "LineString");
	}
	if (kindToken === "POLYGON") {
		const rings = parsePolygonRings(inner);
		if (rings === undefined) return undefined;
		return buildParsed({ type: "Polygon", coordinates: rings }, "Polygon");
	}
	if (kindToken === "MULTIPOLYGON") {
		const polyTexts = splitTopLevelGroups(inner);
		if (polyTexts.length === 0) return undefined;
		const polygons: [number, number][][][] = [];
		for (const polyText of polyTexts) {
			const polyInner = unwrapParens(polyText);
			if (polyInner === undefined) return undefined;
			const rings = parsePolygonRings(polyInner);
			if (rings === undefined) return undefined;
			polygons.push(rings);
		}
		return buildParsed({ type: "MultiPolygon", coordinates: polygons }, "MultiPolygon");
	}
	return undefined;
}

/** Parses a `schema:box` literal (`"southLat westLon northLat eastLon"`), splitting rings across the 180th meridian when `west > east`. */
export function parseGeoBoxGeometry(raw: unknown): TParsedGeometry | undefined {
	if (typeof raw !== "string") return undefined;
	const parts = raw
		.trim()
		.split(/[\s,]+/)
		.filter((part) => part.length > 0);
	if (parts.length !== 4) return undefined;
	const [south, west, north, east] = parts.map(Number);
	if (south === undefined || west === undefined || north === undefined || east === undefined || !validLatLon(west, south) || !validLatLon(east, north) || south > north) {
		return undefined;
	}
	const rect = (w: number, e: number): [number, number][][] => [
		[
			[w, south],
			[e, south],
			[e, north],
			[w, north],
			[w, south],
		],
	];
	if (west <= east) {
		return buildParsed({ type: "Polygon", coordinates: rect(west, east) }, "Polygon");
	}
	return buildParsed({ type: "MultiPolygon", coordinates: [rect(west, LON_MAX), rect(LON_MIN, east)] }, "MultiPolygon");
}
