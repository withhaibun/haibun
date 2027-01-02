/**
 * Pure parser for geographic area and shape encodings (`geosparql:asWKT` and `schema:box`)
 * into `d3-geo` GeoJSON objects, plus planar representative centroids guaranteed to lie inside the shape.
 *
 * WKT and `schema:box` state straight edges in `(lon, lat)` and may carry a CRS prefix:
 * - Default (no prefix) and `CRS84` use `(lon, lat)` axis order.
 * - `EPSG:4326` uses `(lat, lon)` axis order (GeoSPARQL 1.1) and is swapped to `(lon, lat)`.
 * - Any other declared CRS returns `undefined` so the record goes to `READ_STATE.noCoordinates`.
 *
 * Edges are linearly densified in `(lon, lat)` before `d3-geo` reads them (so parallels like `50°N` stay straight
 * instead of bowing along a great circle), and each polygon's rings are oriented independently by planar signed area
 * (never `geoArea > 2π`) so large regions like `-60 -170 60 170` keep their true interior.
 */
import type { GeoPermissibleObjects } from "d3-geo";

const LAT_MIN = -90;
const LAT_MAX = 90;
const LON_MIN = -180;
const LON_MAX = 180;
const TURN = LON_MAX - LON_MIN;
const MAX_EDGE_DEG = 2;

/** Maximum evenly spaced latitude scanlines inspected when finding a polygon's interior point. */
export const MAX_INTERIOR_SCAN_LINES = 16;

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

/** States the longitudes of `coords` without a jump, past ±180° where an edge crosses the 180th meridian, so the planar readings below hold across it. */
// C-DECISION: an edge that spans more than half a turn goes the short way, as a geography's does, since data that crosses the 180th meridian states it so. An edge of a whole turn follows its parallel.
function unrolled(coords: readonly [number, number][]): [number, number][] {
	let turned = 0;
	return coords.map(([lon, lat], at) => {
		const step = lon - (coords[at - 1]?.[0] ?? lon);
		if (Math.abs(step) > TURN / 2 && Math.abs(step) < TURN) turned -= Math.sign(step) * TURN;
		return [lon + turned, lat];
	});
}

/** The unrolled `ring`, closed over the nearer pole where it goes around the globe. */
function closedAroundPole(ring: [number, number][]): [number, number][] {
	const [first, last] = [ring[0], ring.at(-1)];
	if (first === undefined || last === undefined || first[0] === last[0]) return ring;
	const pole = ring.reduce((sum, [, lat]) => sum + lat, 0) < 0 ? LAT_MIN : LAT_MAX;
	return [...ring, [last[0], pole], [first[0], pole], first];
}

/** `hole`, moved by the whole turn that places it in `outer`, whose longitudes may be stated past ±180°. */
function turnedInto(outer: readonly [number, number][], hole: [number, number][]): [number, number][] {
	const turned = [0, TURN, -TURN].map((turn) => hole.map(([lon, lat]): [number, number] => [lon + turn, lat]));
	return turned.find((ring) => ring.some((point) => pointInPlanarRing(point, outer))) ?? hole;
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
		const ring = closedAroundPole(unrolled(closed));
		const [outer] = rings;
		rings.push(outer === undefined ? ring : turnedInto(outer, ring));
	}
	return orientPolygonRings(rings);
}

/** Planar ray-casting test: returns `true` if `pt` lies inside the closed straight-edge `ring`. */
export function pointInPlanarRing(pt: readonly [number, number], ring: readonly [number, number][]): boolean {
	const [px, py] = pt;
	let inside = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const a = ring[i];
		const b = ring[j];
		if (a === undefined || b === undefined) continue;
		const [ax, ay] = a;
		const [bx, by] = b;
		if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
	}
	return inside;
}

function pointInPlanarPolygon(pt: readonly [number, number], rings: readonly [number, number][][]): boolean {
	const [outer, ...holes] = rings;
	if (outer === undefined || !pointInPlanarRing(pt, outer)) return false;
	return holes.every((hole) => !pointInPlanarRing(pt, hole));
}

function planarRingCentroid(ring: readonly [number, number][]): [number, number] | undefined {
	let twiceArea = 0;
	let cx = 0;
	let cy = 0;
	for (let i = 1; i < ring.length; i += 1) {
		const a = ring[i - 1];
		const b = ring[i];
		if (a === undefined || b === undefined) continue;
		const cross = a[0] * b[1] - b[0] * a[1];
		twiceArea += cross;
		cx += (a[0] + b[0]) * cross;
		cy += (a[1] + b[1]) * cross;
	}
	if (Math.abs(twiceArea) < 1e-12) return undefined;
	return [cx / (3 * twiceArea), cy / (3 * twiceArea)];
}

/** Finds a guaranteed interior `[lon, lat]` point for straight-edge polygon `rings` by scanning at most `MAX_INTERIOR_SCAN_LINES` evenly spaced latitudes. */
function interiorPointOfPolygon(rings: readonly [number, number][][]): [number, number] | undefined {
	const [outer] = rings;
	if (outer === undefined || outer.length === 0) return undefined;
	const areaCenter = planarRingCentroid(outer);
	if (areaCenter !== undefined && pointInPlanarPolygon(areaCenter, rings)) return areaCenter;

	let minY = Number.POSITIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	for (const [, y] of outer) {
		if (y < minY) minY = y;
		if (y > maxY) maxY = y;
	}
	if (!Number.isFinite(minY) || !Number.isFinite(maxY) || maxY <= minY) return outer[0];

	let bestPoint: [number, number] | undefined;
	let bestSpan = -1;
	for (let s = 0; s < MAX_INTERIOR_SCAN_LINES; s += 1) {
		const y = minY + ((s + 0.5) / MAX_INTERIOR_SCAN_LINES) * (maxY - minY);
		const xs: number[] = [];
		for (const ring of rings) {
			for (let i = 1; i < ring.length; i += 1) {
				const a = ring[i - 1];
				const b = ring[i];
				if (a === undefined || b === undefined) continue;
				if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
					xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
				}
			}
		}
		xs.sort((a, b) => a - b);
		for (let i = 0; i + 1 < xs.length; i += 2) {
			const x0 = xs[i];
			const x1 = xs[i + 1];
			if (x0 === undefined || x1 === undefined) continue;
			const span = x1 - x0;
			if (span > bestSpan) {
				const candidate: [number, number] = [(x0 + x1) / 2, y];
				if (pointInPlanarPolygon(candidate, rings)) {
					bestSpan = span;
					bestPoint = candidate;
				}
			}
		}
	}
	return bestPoint ?? outer[0];
}

function polygonNetArea(rings: readonly [number, number][][]): number {
	const [outer, ...holes] = rings;
	if (outer === undefined) return 0;
	let area = Math.abs(planarSignedArea(outer));
	for (const hole of holes) area -= Math.abs(planarSignedArea(hole));
	return Math.max(0, area);
}

function buildParsed(geojson: GeoPermissibleObjects, kind: TParsedGeometry["kind"], lonLat: readonly [number, number] | undefined): TParsedGeometry | undefined {
	if (lonLat === undefined) return undefined;
	const [stated, lat] = lonLat;
	const lon = Math.abs(stated) > LON_MAX ? stated - Math.sign(stated) * TURN : stated;
	if (!validLatLon(lon, lat)) return undefined;
	return { geojson, kind, centroid: { latitude: lat, longitude: lon } };
}

/** Parses a `geosparql:asWKT` literal (honoring CRS84 vs EPSG:4326 axis order) into a GeoJSON object and planar interior centroid. */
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
		return buildParsed({ type: "Point", coordinates: pt }, "Point", pt);
	}
	if (kindToken === "LINESTRING") {
		const coords = parseCoordList(inner, swapLatLon);
		if (coords === undefined || coords.length < 2) return undefined;
		const densified = densifyCoords(unrolled(coords));
		const mid = densified[Math.floor(densified.length / 2)];
		return buildParsed({ type: "LineString", coordinates: densified }, "LineString", mid);
	}
	if (kindToken === "POLYGON") {
		const rings = parsePolygonRings(inner, swapLatLon);
		if (rings === undefined) return undefined;
		return buildParsed({ type: "Polygon", coordinates: rings }, "Polygon", interiorPointOfPolygon(rings));
	}
	if (kindToken === "MULTIPOLYGON") {
		const polyTexts = splitTopLevelGroups(inner);
		if (polyTexts.length === 0) return undefined;
		const polygons: [number, number][][][] = [];
		let bestPoly: [number, number][][] | undefined;
		let bestArea = -1;
		for (const polyText of polyTexts) {
			const polyInner = unwrapParens(polyText);
			if (polyInner === undefined) return undefined;
			const rings = parsePolygonRings(polyInner, swapLatLon);
			if (rings === undefined) return undefined;
			polygons.push(rings);
			const area = polygonNetArea(rings);
			if (area > bestArea) {
				bestArea = area;
				bestPoly = rings;
			}
		}
		return buildParsed({ type: "MultiPolygon", coordinates: polygons }, "MultiPolygon", bestPoly === undefined ? undefined : interiorPointOfPolygon(bestPoly));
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
	const midLat = (south + north) / 2;
	if (west <= east) {
		return buildParsed({ type: "Polygon", coordinates: rect(west, east) }, "Polygon", [(west + east) / 2, midLat]);
	}
	return buildParsed({ type: "MultiPolygon", coordinates: [rect(west, LON_MAX), rect(LON_MIN, east)] }, "MultiPolygon", [(west + east + TURN) / 2, midLat]);
}
