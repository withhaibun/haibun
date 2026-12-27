/**
 * The flat map's projections, by `d3-geo`: where a position lies on the map, and the lines, rings and polygons of a region on it.
 */
import { geoArea, geoContains, geoEqualEarth, geoEquirectangular, geoMercator, geoPath, type GeoContext, type GeoPermissibleObjects, type GeoProjection } from "d3-geo";
import { EQUAL_EARTH, EQUIRECTANGULAR, MERCATOR, type TMapProjection } from "../domains/projections.js";
import { pointInPlanarRing } from "./spatial-geometry.js";

/** A flat map centred at `(0, 0, 0)`, `width` by `height` world units, with north up. `scale` is the one its projection takes. It reaches as far north and south as `maxLatitude`. */
export type TFlatMap = { readonly projection: TMapProjection; readonly scale: number; readonly width: number; readonly height: number; readonly maxLatitude: number };

/** The width of a flat map, a world unit to a degree of the equator. */
const MAP_WIDTH = 360;
/** The latitude at which a Mercator map of the world is as high as it is wide (https://epsg.io/3857). */
const MERCATOR_MAX_LATITUDE = (Math.atan(Math.sinh(Math.PI)) * 180) / Math.PI;
const PROJECTIONS = {
	[EQUIRECTANGULAR]: { of: geoEquirectangular, maxLatitude: 90 },
	[EQUAL_EARTH]: { of: geoEqualEarth, maxLatitude: 90 },
	[MERCATOR]: { of: geoMercator, maxLatitude: MERCATOR_MAX_LATITUDE },
} as const satisfies Record<TMapProjection, unknown>;

/** Returns `projection` at `scale`, centred at the origin. */
const scaled = (projection: TMapProjection, scale: number): GeoProjection => PROJECTIONS[projection].of().scale(scale).translate([0, 0]).precision(0.5);
/** Returns how far from the centre `projection` at a scale of 1 draws a position. */
const reach = (projection: TMapProjection, at: [number, number]): [number, number] => {
	const [x, y] = scaled(projection, 1)(at) ?? [Number.NaN, Number.NaN];
	return [Math.abs(x), Math.abs(y)];
};

/** Returns the flat map of the world in `projection`. */
export function flatMapOf(projection: TMapProjection): TFlatMap {
	const { maxLatitude } = PROJECTIONS[projection];
	const scale = MAP_WIDTH / (2 * reach(projection, [180, 0])[0]);
	return { projection, scale, width: MAP_WIDTH, height: 2 * scale * reach(projection, [0, maxLatitude])[1], maxLatitude };
}

export const DEFAULT_FLAT_MAP: TFlatMap = flatMapOf(EQUIRECTANGULAR);

/** Returns the `d3-geo` projection of `map`, whose y points south. The functions below turn it, so y points north. */
export const buildFlatMapProjection = ({ projection, scale }: TFlatMap = DEFAULT_FLAT_MAP): GeoProjection => scaled(projection, scale);

/** Projects a WGS84 `(latitude, longitude)` point onto the flat map plane (`+x` east, `+y` north), or returns `undefined` where the map doesn't reach. */
export function projectFlatMap(latitude: number, longitude: number, map: TFlatMap = DEFAULT_FLAT_MAP): { readonly x: number; readonly y: number } | undefined {
	if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > map.maxLatitude || longitude < -180 || longitude > 180) return undefined;
	const raw = buildFlatMapProjection(map)([longitude, latitude]);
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

/** How far apart, in world units, two places on the map are the same one, since a projection and its inverse are rounded. */
const SAME_PLACE = 1e-3;

/** Returns the ID of the smallest shape containing world point `(worldX, worldY)` on the flat map plane, or `undefined`. */
export function pickFlatMapShape(
	worldX: number,
	worldY: number,
	shapes: readonly { readonly id: string; readonly geojson: GeoPermissibleObjects }[],
	map: TFlatMap = DEFAULT_FLAT_MAP,
): string | undefined {
	if (shapes.length === 0) return undefined;
	const inverted = buildFlatMapProjection(map).invert?.([worldX, -worldY]);
	if (inverted === null || inverted === undefined) return undefined;
	const [lon, lat] = inverted;
	// Beyond the outline of the world, the inverse names a position that the map draws elsewhere.
	const drawn = projectFlatMap(lat, lon, map);
	if (drawn === undefined || Math.hypot(drawn.x - worldX, drawn.y - worldY) > SAME_PLACE) return undefined;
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
