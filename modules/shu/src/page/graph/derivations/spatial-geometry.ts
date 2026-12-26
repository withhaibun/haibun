/**
 * Pure parser for geographic area and shape encodings (`geosparql:asWKT` and `schema:box`)
 * into `d3-geo` GeoJSON objects, plus representative centroids via `d3-geo`'s `geoCentroid`.
 *
 * WKT and `schema:box` state straight edges in `(lon, lat)` and may carry a CRS prefix:
 * - Default (no prefix) and `CRS84` use `(lon, lat)` axis order.
 * - `EPSG:4326` uses `(lat, lon)` axis order (GeoSPARQL 1.1) and is swapped to `(lon, lat)`.
 * - Any other declared CRS returns `undefined` so the record goes to `READ_STATE.outOfPicture`.
 *
 * Edges are linearly densified in `(lon, lat)` before `d3-geo` reads them (so parallels like `50°N` stay straight
 * instead of bowing along a great circle), and each polygon's rings are oriented independently by planar signed area
 * (never `geoArea > 2π`) so large regions like `-60 -170 60 170` keep their true interior.
 */
import { geoCentroid, type GeoPermissibleObjects } from "d3-geo";

const LAT_MIN = -90;
const LAT_MAX = 90;
const LON_MIN = -180;
const LON_MAX = 180;
const MAX_EDGE_DEG = 2;

/** A parsed WGS84 geometry ready for `d3-geo` clipping and projection. */
export type TParsedGeometry = {
	readonly geojson: GeoPermissibleObjects;
	readonly centroid: { readonly latitude: number; readonly longitude: number };
	readonly kind: "Point" | "LineString" | "Polygon" | "MultiPolygon";
};

const validLatLon = (lon: number, lat: number): boolean => Number.isFinite(lon) && Number.isFinite(lat) && lon >= LON_MIN && lon <= LON_MAX && lat >= LAT_MIN && lat <= LAT_MAX;

type TCrsMode = "lon-lat" | "lat-lon" | "unsupported";

function parseCrsPrefix(raw: string): { readonly body: string; readonly mode: TCrsMode } {
	const match = /^\s*<([^>]+)>\s+([\s\S]*)$/.exec(raw);
	if (!match) return { body: raw.trim(), mode: "lon-lat" };
	const iri = (match[1] ?? "").trim();
	const body = (match[2] ?? "").trim();
	if (/crs\/OGC\/[^/]+\/CRS84$/i.test(iri) || /^urn:ogc:def:crs:OGC:[^:]*:CRS84$/i.test(iri)) {
		return { body, mode: "lon-lat" };
	}
	if (/crs\/EPSG\/[^/]+\/4326$/i.test(iri) || /^urn:ogc:def:crs:EPSG:[^:]*:4326$/i.test(iri)) {
		return { body, mode: "lat-lon" };
	}
	return { body, mode: "unsupported" };
}

/** Parses a space-separated coordinate pair list into `[lon, lat][]`, swapping `(lat, lon)` when `swapLatLon` is true. */
function parseCoordList(raw: string, swapLatLon: boolean): [number, number][] | undefined {
	const parts = raw
		.split(",")
		.map((part) => part.trim())
		.filter((part) => part.length > 0);
	if (parts.length === 0) return undefined;
	const coords: [number, number][] = [];
	for (const part of parts) {
		const nums = part.split(/\s+/).map(Number);
		const [first, second] = nums;
		if (nums.length < 2 || first === undefined || second === undefined) return undefined;
		const lon = swapLatLon ? second : first;
		const lat = swapLatLon ? first : second;
		if (!validLatLon(lon, lat)) return undefined;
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

/** Densifies edges linearly in `(lon, lat)` so straight parallels and meridians do not bow along great circles. */
function densifyCoords(coords: readonly [number, number][]): [number, number][] {
	if (coords.length < 2) return [...coords];
	const out: [number, number][] = [];
	for (let i = 0; i < coords.length - 1; i += 1) {
		const a = coords[i];
		const b = coords[i + 1];
		if (a === undefined || b === undefined) continue;
		const dx = b[0] - a[0];
		const dy = b[1] - a[1];
		const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / MAX_EDGE_DEG));
		out.push(a);
		for (let s = 1; s < steps; s += 1) {
			const t = s / steps;
			out.push([a[0] + dx * t, a[1] + dy * t]);
		}
	}
	const last = coords[coords.length - 1];
	if (last !== undefined) out.push(last);
	return out;
}

/** Twice the planar signed area of a closed ring in `(lon, lat)`. Positive = counter-clockwise, negative = clockwise. */
function planarSignedArea(ring: readonly [number, number][]): number {
	let sum = 0;
	for (let i = 1; i < ring.length; i += 1) {
		const a = ring[i - 1];
		const b = ring[i];
		if (a === undefined || b === undefined) continue;
		sum += a[0] * b[1] - b[0] * a[1];
	}
	return sum;
}

/** Orients one polygon's rings independently for `d3-geo`: exterior ring clockwise (`area < 0`), holes CCW (`area > 0`). */
function orientPolygonRings(rings: readonly [number, number][][]): [number, number][][] {
	return rings.map((ring, idx) => {
		const densified = densifyCoords(ring);
		const area = planarSignedArea(densified);
		const shouldReverse = idx === 0 ? area > 0 : area < 0;
		return shouldReverse ? [...densified].reverse() : densified;
	});
}

function parsePolygonRings(inner: string, swapLatLon: boolean): [number, number][][] | undefined {
	const ringTexts = splitTopLevelGroups(inner);
	if (ringTexts.length === 0) return undefined;
	const rings: [number, number][][] = [];
	for (const text of ringTexts) {
		const unwrapped = unwrapParens(text);
		if (unwrapped === undefined) return undefined;
		const coords = parseCoordList(unwrapped, swapLatLon);
		if (coords === undefined) return undefined;
		const closed = ensureClosedRing(coords);
		if (closed === undefined) return undefined;
		rings.push(closed);
	}
	return orientPolygonRings(rings);
}

function buildParsed(geojson: GeoPermissibleObjects, kind: TParsedGeometry["kind"]): TParsedGeometry | undefined {
	const [lon, lat] = geoCentroid(geojson);
	if (!validLatLon(lon, lat)) return undefined;
	return { geojson, kind, centroid: { latitude: lat, longitude: lon } };
}

/** Parses a `geosparql:asWKT` literal (honoring CRS84 vs EPSG:4326 axis order) into a GeoJSON object and `d3-geo` centroid. */
export function parseWktGeometry(raw: unknown): TParsedGeometry | undefined {
	if (typeof raw !== "string") return undefined;
	const { body: withoutCrs, mode } = parseCrsPrefix(raw);
	if (mode === "unsupported") return undefined;
	const swapLatLon = mode === "lat-lon";
	const match = /^(POINT|LINESTRING|POLYGON|MULTIPOLYGON)\s*(?:\([\s\S]*\))$/i.exec(withoutCrs);
	if (!match) return undefined;
	const kindToken = (match[1] ?? "").toUpperCase();
	const openIdx = withoutCrs.indexOf("(");
	const inner = unwrapParens(withoutCrs.slice(openIdx));
	if (inner === undefined) return undefined;

	if (kindToken === "POINT") {
		const coords = parseCoordList(inner, swapLatLon);
		const [pt] = coords ?? [];
		if (coords?.length !== 1 || pt === undefined) return undefined;
		return buildParsed({ type: "Point", coordinates: pt }, "Point");
	}
	if (kindToken === "LINESTRING") {
		const coords = parseCoordList(inner, swapLatLon);
		if (coords === undefined || coords.length < 2) return undefined;
		return buildParsed({ type: "LineString", coordinates: densifyCoords(coords) }, "LineString");
	}
	if (kindToken === "POLYGON") {
		const rings = parsePolygonRings(inner, swapLatLon);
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
			const rings = parsePolygonRings(polyInner, swapLatLon);
			if (rings === undefined) return undefined;
			polygons.push(rings);
		}
		return buildParsed({ type: "MultiPolygon", coordinates: polygons }, "MultiPolygon");
	}
	return undefined;
}

/** Parses a `schema:box` literal (`"southLat westLon northLat eastLon"`), densifying straight lon/lat edges and splitting across ±180° when `west > east`. */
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
	const rect = (w: number, e: number): [number, number][][] =>
		orientPolygonRings([
			[
				[w, south],
				[e, south],
				[e, north],
				[w, north],
				[w, south],
			],
		]);
	if (west <= east) {
		return buildParsed({ type: "Polygon", coordinates: rect(west, east) }, "Polygon");
	}
	return buildParsed({ type: "MultiPolygon", coordinates: [rect(west, LON_MAX), rect(LON_MIN, east)] }, "MultiPolygon");
}
