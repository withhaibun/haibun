/**
 * Pure `d3-geo` flat map projections, line/polygon streaming collectors, graticule and Natural Earth border projection,
 * and antimeridian-aware bounding-box-to-cell conversion over core's `cellsCoveringBox`.
 *
 * Web Mercator returns `undefined` beyond `MERCATOR_MAX_LAT` (`±85.05112878°`) instead of clamping, so records
 * beyond the projected map boundary land at `READ_STATE.outOfPicture` and match box queries.
 */
import { geoEquirectangular, geoGraticule10, geoMercator, geoPath, type GeoContext, type GeoPermissibleObjects, type GeoProjection } from "d3-geo";
import { cellsCoveringBox, type TGeoBox } from "@haibun/core/lib/records/derivations/spatial-cell.js";
import { WORLD_BORDERS_ARCS_B64, WORLD_BORDERS_SCALE } from "../domains/world-borders.js";

/** Standard Web Mercator latitude limit (degrees). Latitudes strictly beyond this are unprojectable. */
export const MERCATOR_MAX_LAT = 85.05112878 as const;

export const FLAT_MAP_PROJECTION = { equirectangular: "equirectangular", mercator: "mercator" } as const;
export type TFlatMapProjectionKind = (typeof FLAT_MAP_PROJECTION)[keyof typeof FLAT_MAP_PROJECTION];

/** Dimensions and projection configuration for the flat map plane (in world units centred at `(0, 0, 0)`). */
export type TFlatMapOptions = { readonly kind: TFlatMapProjectionKind; readonly width: number; readonly height: number };

export const DEFAULT_FLAT_MAP: TFlatMapOptions = { kind: FLAT_MAP_PROJECTION.equirectangular, width: 360, height: 180 };

/** Builds a `d3-geo` projection mapped into centred world coordinates `[-width/2, width/2] × [-height/2, height/2]` with `+y` north. */
export function buildFlatMapProjection(options: TFlatMapOptions = DEFAULT_FLAT_MAP): GeoProjection {
	const { kind, width } = options;
	const projection = kind === FLAT_MAP_PROJECTION.mercator ? geoMercator() : geoEquirectangular();
	const scale = width / (2 * Math.PI);
	// d3-geo projects with +y pointing south (SVG convention); y is flipped in projectLatLon and collectors so +y is north.
	return projection.scale(scale).translate([0, 0]).precision(0.5);
}

/** Projects a WGS84 `(latitude, longitude)` point onto the flat map plane (`+x` east, `+y` north), or returns `undefined`
 *  when outside valid WGS84 range or beyond `MERCATOR_MAX_LAT` under Web Mercator. */
export function projectFlatMap(latitude: number, longitude: number, options: TFlatMapOptions = DEFAULT_FLAT_MAP): { readonly x: number; readonly y: number } | undefined {
	if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return undefined;
	if (options.kind === FLAT_MAP_PROJECTION.mercator && Math.abs(latitude) > MERCATOR_MAX_LAT) return undefined;
	const proj = buildFlatMapProjection(options);
	const raw = proj([longitude, latitude]);
	if (raw === null) return undefined;
	const [px, py] = raw;
	const x = px === 0 ? 0 : px;
	const y = py === 0 ? 0 : -py;
	if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
	if (options.kind === FLAT_MAP_PROJECTION.mercator && Math.abs(y) > options.height / 2 + 1e-6) return undefined;
	return { x, y };
}

/** Converts projected flat-map line segments from `d3-geo`'s streaming path context (`+y` flipped to north). */
export function collectGeoJsonSegments(geojson: GeoPermissibleObjects, projection: GeoProjection, maxAbsY?: number): number[] {
	const segments: number[] = [];
	let curX = 0;
	let curY = 0;
	let startX = 0;
	let startY = 0;
	let hasPoint = false;
	const inside = (y: number): boolean => maxAbsY === undefined || Math.abs(y) <= maxAbsY + 1e-6;
	const pushSeg = (x0: number, y0: number, x1: number, y1: number): void => {
		if (inside(y0) && inside(y1)) segments.push(x0, y0, 0, x1, y1, 0);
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
export function collectGeoJsonRings(geojson: GeoPermissibleObjects, projection: GeoProjection, maxAbsY?: number): [number, number][][] {
	const rings: [number, number][][] = [];
	let active: [number, number][] = [];
	const clampY = (y: number): number => (maxAbsY === undefined ? y : Math.max(-maxAbsY, Math.min(maxAbsY, y)));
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
			active.push([x, clampY(-y)]);
		},
		lineTo(x, y) {
			active.push([x, clampY(-y)]);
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
	const projection = buildFlatMapProjection(options);
	const maxAbsY = options.kind === FLAT_MAP_PROJECTION.mercator ? options.height / 2 : undefined;
	return new Float32Array(collectGeoJsonSegments(worldBordersGeoJson(), projection, maxAbsY));
}

/** Projects a `d3-geo` 10° graticule and map frame into flat `THREE.LineSegments` XYZ vertices. */
export function flatMapGraticuleSegments(options: TFlatMapOptions = DEFAULT_FLAT_MAP): Float32Array {
	const projection = buildFlatMapProjection(options);
	const maxAbsY = options.kind === FLAT_MAP_PROJECTION.mercator ? options.height / 2 : undefined;
	const lines = collectGeoJsonSegments(geoGraticule10(), projection, maxAbsY);
	const hw = options.width / 2;
	const hh = options.height / 2;
	lines.push(-hw, -hh, 0, hw, -hh, 0, hw, -hh, 0, hw, hh, 0, hw, hh, 0, -hw, hh, 0, -hw, hh, 0, -hw, -hh, 0);
	return new Float32Array(lines);
}

/** Converts a flat-map bounding box to bounded hierarchical cell-key prefixes (splitting across the 180th meridian). */
export function flatMapBoxToCells(box: TGeoBox, options?: { readonly maxCells?: number; readonly precision?: number }): string[] {
	return cellsCoveringBox(box, options);
}
