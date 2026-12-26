/**
 * Pure `d3-geo` flat map projection (equirectangular), line/polygon streaming collectors, graticule, and
 * bundled Natural Earth border projection.
 */
import { geoArea, geoContains, geoEquirectangular, geoGraticule10, geoPath, type GeoContext, type GeoPermissibleObjects, type GeoProjection } from "d3-geo";
import { WORLD_BORDERS_ARCS_B64, WORLD_BORDERS_SCALE } from "../domains/world-borders.js";
import { pointInPlanarRing } from "./spatial-geometry.js";

/** Dimensions for the equirectangular flat map plane (in world units centred at `(0, 0, 0)`). */
export type TFlatMapOptions = { readonly width: number; readonly height: number };

export const DEFAULT_FLAT_MAP: TFlatMapOptions = { width: 360, height: 180 };

/** Builds a `d3-geo` equirectangular projection mapped into centred world coordinates `[-width/2, width/2] × [-height/2, height/2]` with `+y` north. */
export function buildFlatMapProjection(options: TFlatMapOptions = DEFAULT_FLAT_MAP): GeoProjection {
	const scale = options.width / (2 * Math.PI);
	// d3-geo projects with +y pointing south (SVG convention); y is flipped in projectFlatMap and collectors so +y is north.
	return geoEquirectangular().scale(scale).translate([0, 0]).precision(0.5);
}

/** Projects a WGS84 `(latitude, longitude)` point onto the flat map plane (`+x` east, `+y` north), or returns `undefined` when out of range. */
export function projectFlatMap(latitude: number, longitude: number, options: TFlatMapOptions = DEFAULT_FLAT_MAP): { readonly x: number; readonly y: number } | undefined {
	if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return undefined;
	const raw = buildFlatMapProjection(options)([longitude, latitude]);
	if (raw === null) return undefined;
	const [px, py] = raw;
	const x = px === 0 ? 0 : px;
	const y = py === 0 ? 0 : -py;
	if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
	return { x, y };
}

/** Converts projected flat-map line segments from `d3-geo`'s streaming path context (`+y` flipped to north). */
export function collectGeoJsonSegments(geojson: GeoPermissibleObjects, projection: GeoProjection): number[] {
	const segments: number[] = [];
	let curX = 0;
	let curY = 0;
	let startX = 0;
	let startY = 0;
	let hasPoint = false;
	const pushSeg = (x0: number, y0: number, x1: number, y1: number): void => {
		segments.push(x0, y0, 0, x1, y1, 0);
	};
	const ctx: GeoContext = {
		beginPath() {
			hasPoint = false;
		},
		moveTo(x, y) {
			curX = x;
			curY = -y;
			startX = curX;
			startY = curY;
			hasPoint = true;
		},
		lineTo(x, y) {
			const nx = x;
			const ny = -y;
			if (hasPoint) pushSeg(curX, curY, nx, ny);
			curX = nx;
			curY = ny;
			hasPoint = true;
		},
		closePath() {
			if (hasPoint) pushSeg(curX, curY, startX, startY);
			curX = startX;
			curY = startY;
		},
		arc() {
			// Point markers are rendered by Shu's node layer rather than basemap paths.
		},
	};
	geoPath(projection, ctx)(geojson);
	return segments;
}

/** Collects closed 2D rings (`[x, y][][]`) for `Polygon`/`MultiPolygon` geometries after `d3-geo` antimeridian clipping. */
export function collectGeoJsonRings(geojson: GeoPermissibleObjects, projection: GeoProjection): [number, number][][] {
	const rings: [number, number][][] = [];
	let active: [number, number][] = [];
	const flush = (): void => {
		if (active.length >= 3) rings.push(active);
		active = [];
	};
	const ctx: GeoContext = {
		beginPath() {
			active = [];
		},
		moveTo(x, y) {
			flush();
			active.push([x, -y]);
		},
		lineTo(x, y) {
			active.push([x, -y]);
		},
		closePath() {
			flush();
		},
		arc() {
			// Points are rendered as graph nodes.
		},
	};
	geoPath(projection, ctx)(geojson);
	flush();
	return rings;
}

let cachedWorldBorders: GeoPermissibleObjects | undefined;

/** Decodes bundled Natural Earth arcs (`WORLD_BORDERS_ARCS_B64`) into a cached GeoJSON `MultiLineString`. */
export function worldBordersGeoJson(): GeoPermissibleObjects {
	if (cachedWorldBorders !== undefined) return cachedWorldBorders;
	const binary = globalThis.atob(WORLD_BORDERS_ARCS_B64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
	const view = new DataView(bytes.buffer);
	const coordinates: [number, number][][] = [];
	let byteOffset = 0;
	while (byteOffset + 2 <= view.byteLength) {
		const count = view.getInt16(byteOffset, true);
		byteOffset += 2;
		const needed = count * 4;
		if (count < 0 || byteOffset + needed > view.byteLength) {
			throw new Error(`corrupt world-borders arc buffer at byte ${byteOffset}`);
		}
		const line: [number, number][] = [];
		for (let p = 0; p < count; p += 1) {
			const lon = view.getInt16(byteOffset, true) / WORLD_BORDERS_SCALE;
			const lat = view.getInt16(byteOffset + 2, true) / WORLD_BORDERS_SCALE;
			byteOffset += 4;
			line.push([lon, lat]);
		}
		coordinates.push(line);
	}
	cachedWorldBorders = { type: "MultiLineString", coordinates };
	return cachedWorldBorders;
}

/** Projects Natural Earth coastlines/borders into flat `THREE.LineSegments` XYZ vertices via `d3-geo`. */
export function flatMapBorderSegments(options: TFlatMapOptions = DEFAULT_FLAT_MAP): Float32Array {
	return new Float32Array(collectGeoJsonSegments(worldBordersGeoJson(), buildFlatMapProjection(options)));
}

/** Projects a `d3-geo` 10° graticule and map frame into flat `THREE.LineSegments` XYZ vertices. */
export function flatMapGraticuleSegments(options: TFlatMapOptions = DEFAULT_FLAT_MAP): Float32Array {
	const lines = collectGeoJsonSegments(geoGraticule10(), buildFlatMapProjection(options));
	const hw = options.width / 2;
	const hh = options.height / 2;
	lines.push(-hw, -hh, 0, hw, -hh, 0, hw, -hh, 0, hw, hh, 0, hw, hh, 0, -hw, hh, 0, -hw, hh, 0, -hw, -hh, 0);
	return new Float32Array(lines);
}

/** One projected polygon ring group with its holes kept separate from its outer boundary. */
export type TProjectedPolygon = { readonly outer: [number, number][]; readonly holes: [number, number][][] };

function ringAbsArea(ring: readonly [number, number][]): number {
	let sum = 0;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const a = ring[j];
		const b = ring[i];
		if (a === undefined || b === undefined) continue;
		sum += a[0] * b[1] - b[0] * a[1];
	}
	return Math.abs(sum);
}

/** Collects projected polygons paired with their own holes after `d3-geo` antimeridian clipping. */
export function collectGeoJsonPolygons(geojson: GeoPermissibleObjects, projection: GeoProjection): TProjectedPolygon[] {
	const polygons: GeoPermissibleObjects[] =
		geojson.type === "MultiPolygon" && "coordinates" in geojson
			? (geojson.coordinates as [number, number][][][]).map((coordinates) => ({ type: "Polygon" as const, coordinates }))
			: [geojson];
	const result: TProjectedPolygon[] = [];
	for (const poly of polygons) {
		const sorted = collectGeoJsonRings(poly, projection)
			.map((ring) => ({ ring, area: ringAbsArea(ring) }))
			.sort((a, b) => b.area - a.area);
		const entries: Array<{ readonly outer: [number, number][]; readonly area: number; readonly holes: [number, number][][] }> = [];
		for (const item of sorted) {
			const sample = item.ring[0];
			if (sample === undefined) continue;
			let container: (typeof entries)[number] | undefined;
			let depth = 0;
			for (const entry of entries) {
				if (pointInPlanarRing(sample, entry.outer)) {
					depth += 1;
					if (entry.holes.every((hole) => !pointInPlanarRing(sample, hole))) {
						container = entry;
					} else {
						depth += 1;
					}
				}
			}
			if (container !== undefined && depth % 2 === 1) container.holes.push(item.ring);
			else entries.push({ outer: item.ring, area: item.area, holes: [] });
		}
		for (const { outer, holes } of entries) result.push({ outer, holes });
	}
	return result;
}

/** Returns the ID of the smallest shape containing world point `(worldX, worldY)` on the flat map plane, or `undefined`. */
export function pickFlatMapShape(
	worldX: number,
	worldY: number,
	shapes: readonly { readonly id: string; readonly geojson: GeoPermissibleObjects }[],
	options: TFlatMapOptions = DEFAULT_FLAT_MAP,
): string | undefined {
	if (shapes.length === 0) return undefined;
	const inverted = buildFlatMapProjection(options).invert?.([worldX, -worldY]);
	if (inverted === null || inverted === undefined) return undefined;
	const [lon, lat] = inverted;
	if (!Number.isFinite(lon) || !Number.isFinite(lat) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return undefined;
	let bestId: string | undefined;
	let bestArea = Number.POSITIVE_INFINITY;
	for (const shape of shapes) {
		if (!geoContains(shape.geojson, [lon, lat])) continue;
		const area = geoArea(shape.geojson);
		if (area < bestArea) {
			bestArea = area;
			bestId = shape.id;
		}
	}
	return bestId;
}
