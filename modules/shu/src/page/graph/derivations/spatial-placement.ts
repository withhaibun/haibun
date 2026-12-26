/**
 * Pure spatial placement of visible graph nodes for `VIEW.map`.
 *
 * Reuses core's `positionFromFields` with each type's declared property relations (`rels`), parses declared
 * `geosparql:asWKT` and `schema:box` geometries via `spatial-geometry.ts`, and follows declared location edges
 * (`schema:location`, `schema:contentLocation`, `schema:spatialCoverage`) strictly in declaration order over
 * visible nodes alone. A record whose linked `Place` is hidden by access control resolves identically to an
 * unplaced record, and both (plus Web Mercator latitudes beyond `MERCATOR_MAX_LAT`) sit in the
 * `READ_STATE.outOfPicture` margin station beside the map frame.
 */
import type { GeoPermissibleObjects } from "d3-geo";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { cellKeyOf, positionFromFields } from "@haibun/core/lib/records/derivations/spatial-cell.js";
import { SPATIAL_DENSITY_PREFIX_LENGTH } from "../domains/scene-mode.js";
import { parseGeoBoxGeometry, parseWktGeometry } from "./spatial-geometry.js";
import { DEFAULT_FLAT_MAP, projectFlatMap, type TFlatMapOptions } from "./spatial-projection.js";

/** Default geohash precision for aggregating visible placed points into summary density cells. */
export const DEFAULT_SUMMARY_CELL_PRECISION = SPATIAL_DENSITY_PREFIX_LENGTH;

const LOCATION_EDGE_RELS: readonly string[] = [LinkRelations.LOCATION.rel, LinkRelations.CONTENT_LOCATION.rel, LinkRelations.SPATIAL_COVERAGE.rel];
const LOCATION_EDGE_REL_SET: ReadonlySet<string> = new Set(LOCATION_EDGE_RELS);

/** Minimal catalog metadata needed to resolve a record's declared spatial fields and edges. */
export type TSpatialTypeMeta = { readonly rels?: Readonly<Record<string, string>>; readonly edges?: Readonly<Record<string, { readonly rel: string }>> };

export type TSpatialCatalog = { typeMeta(type: string): TSpatialTypeMeta | undefined };

/** Minimal node and edge shapes consumed from `GraphModel`. */
export type TSpatialNodeInput = { readonly id: string; readonly type: string; readonly displayLabel?: string; readonly properties: Readonly<Record<string, unknown>> };

export type TSpatialEdgeInput = { readonly from: string; readonly to: string; readonly predicate: string };

/** Bounding box of the `READ_STATE.outOfPicture` margin station on the `z = 0` plane. */
export type TStationBounds = { readonly xMin: number; readonly xMax: number; readonly yMin: number; readonly yMax: number };

/** A resolved placed or unplaced node on the flat map plane. */
export type TSpatialNodePlace =
	| { readonly x: number; readonly y: number; readonly latitude: number; readonly longitude: number; readonly cellKey: string; readonly unplaced?: undefined }
	| { readonly x: number; readonly y: number; readonly unplaced: true };

/** A rendered area/shape record (`geosparql:asWKT` or `schema:box`) anchored at its projected centroid. */
export type TSpatialShape = {
	readonly id: string;
	readonly label: string;
	readonly geojson: GeoPermissibleObjects;
	readonly latitude: number;
	readonly longitude: number;
	readonly x: number;
	readonly y: number;
};

/** An aggregated density bucket over visible placed records, with sorted member IDs for keyboard-accessible cell links. */
export type TSpatialDensityBucket = { readonly cell: string; readonly count: number; readonly recordIds: readonly string[] };

/** Returns the buckets from the most records to the fewest, and by cell where two hold as many. */
export const densestFirst = (buckets: readonly TSpatialDensityBucket[]): TSpatialDensityBucket[] => [...buckets].sort((a, b) => b.count - a.count || a.cell.localeCompare(b.cell));

/** Full placement result consumed by `MapMode`, `MapOverlay`, and `spatialSummary`. */
export type TSpatialPlacement = {
	readonly map: TFlatMapOptions;
	readonly places: ReadonlyMap<string, TSpatialNodePlace>;
	readonly shapes: readonly TSpatialShape[];
	readonly stationBounds: TStationBounds | undefined;
	readonly density: readonly TSpatialDensityBucket[];
};

/** Derives sorted unplaced record IDs from `places` (single source of truth). */
export function unplacedIdsOf(places: ReadonlyMap<string, { readonly unplaced?: true }>): string[] {
	const ids: string[] = [];
	for (const [id, place] of places) {
		if (place.unplaced === true) ids.push(id);
	}
	return ids.sort();
}

const STATION_GAP = 18;
const STATION_COL_W = 46;
const STATION_ROW_H = 14;
const STATION_COLS = 3;
const STATION_PAD = 8;

type TDirectResolved = { readonly latitude: number; readonly longitude: number; readonly cellKey: string; readonly geojson?: GeoPermissibleObjects };

function fieldNameForRel(rels: Readonly<Record<string, string>> | undefined, rel: string): string | undefined {
	if (rels === undefined) return undefined;
	return Object.entries(rels).find(([, mapped]) => mapped === rel)?.[0];
}

function directOf(node: TSpatialNodeInput, meta: TSpatialTypeMeta | undefined): TDirectResolved | undefined {
	const pos = positionFromFields(node.properties, meta?.rels);
	const wktField = fieldNameForRel(meta?.rels, LinkRelations.AS_WKT.rel);
	const boxField = fieldNameForRel(meta?.rels, LinkRelations.BOX.rel);
	const shape =
		(wktField === undefined ? undefined : parseWktGeometry(node.properties[wktField])) ?? (boxField === undefined ? undefined : parseGeoBoxGeometry(node.properties[boxField]));
	if (pos !== undefined) {
		return shape === undefined ? pos : { ...pos, geojson: shape.geojson };
	}
	if (shape !== undefined) {
		const { latitude, longitude } = shape.centroid;
		return { latitude, longitude, cellKey: cellKeyOf(latitude, longitude), geojson: shape.geojson };
	}
	return undefined;
}

/** Resolves indirect target IDs in declared edge order (sorting multi-valued targets deterministically by ID). */
function orderedLocationTargets(node: TSpatialNodeInput, meta: TSpatialTypeMeta | undefined, outgoingByPredicate: ReadonlyMap<string, readonly string[]>): string[] {
	const targets: string[] = [];
	if (meta?.edges !== undefined) {
		for (const [edgeField, edgeDecl] of Object.entries(meta.edges)) {
			if (!LOCATION_EDGE_REL_SET.has(edgeDecl.rel)) continue;
			const hits = outgoingByPredicate.get(edgeField) ?? outgoingByPredicate.get(edgeDecl.rel);
			if (hits !== undefined && hits.length > 0) targets.push(...[...hits].sort());
		}
		return targets;
	}
	for (const rel of LOCATION_EDGE_RELS) {
		const hits = outgoingByPredicate.get(rel);
		if (hits !== undefined && hits.length > 0) targets.push(...[...hits].sort());
	}
	return targets;
}

function stationLayout(unplacedIds: readonly string[], map: TFlatMapOptions): { slots: Map<string, { x: number; y: number }>; bounds: TStationBounds | undefined } {
	const slots = new Map<string, { x: number; y: number }>();
	if (unplacedIds.length === 0) return { slots, bounds: undefined };
	const sorted = [...unplacedIds].sort();
	const cols = Math.min(STATION_COLS, sorted.length);
	const rows = Math.ceil(sorted.length / cols);
	const xMin = map.width / 2 + STATION_GAP;
	const xMax = xMin + cols * STATION_COL_W + STATION_PAD * 2;
	const yMax = map.height / 2;
	const yMin = yMax - rows * STATION_ROW_H - STATION_PAD * 2;
	for (let i = 0; i < sorted.length; i += 1) {
		const id = sorted[i];
		if (id === undefined) continue;
		const col = i % cols;
		const row = Math.floor(i / cols);
		slots.set(id, { x: xMin + STATION_PAD + (col + 0.5) * STATION_COL_W, y: yMax - STATION_PAD - (row + 0.5) * STATION_ROW_H });
	}
	return { slots, bounds: { xMin, xMax, yMin, yMax } };
}

/** Places all visible nodes onto the flat map plane (`z = 0`), placing unlocated and out-of-range records into `READ_STATE.outOfPicture`. */
export function resolveSpatialPlacement(
	nodes: readonly TSpatialNodeInput[],
	edges: readonly TSpatialEdgeInput[],
	catalog: TSpatialCatalog,
	options: { readonly map?: TFlatMapOptions; readonly cellPrecision?: number } = {},
): TSpatialPlacement {
	const map = options.map ?? DEFAULT_FLAT_MAP;
	const cellPrecision = options.cellPrecision ?? DEFAULT_SUMMARY_CELL_PRECISION;

	const outgoing = new Map<string, Map<string, string[]>>();
	for (const edge of edges) {
		let byPred = outgoing.get(edge.from);
		if (byPred === undefined) {
			byPred = new Map();
			outgoing.set(edge.from, byPred);
		}
		const list = byPred.get(edge.predicate);
		if (list === undefined) byPred.set(edge.predicate, [edge.to]);
		else list.push(edge.to);
	}

	const directById = new Map<string, TDirectResolved>();
	for (const node of nodes) {
		const resolved = directOf(node, catalog.typeMeta(node.type));
		if (resolved !== undefined) directById.set(node.id, resolved);
	}

	const places = new Map<string, TSpatialNodePlace>();
	const shapes: TSpatialShape[] = [];
	const unplacedIds: string[] = [];
	const cellMembers = new Map<string, string[]>();

	for (const node of nodes) {
		let resolved = directById.get(node.id);
		if (resolved === undefined) {
			const byPred = outgoing.get(node.id);
			if (byPred !== undefined) {
				for (const targetId of orderedLocationTargets(node, catalog.typeMeta(node.type), byPred)) {
					const target = directById.get(targetId);
					if (target !== undefined) {
						resolved = { latitude: target.latitude, longitude: target.longitude, cellKey: target.cellKey };
						break;
					}
				}
			}
		}
		const projected = resolved === undefined ? undefined : projectFlatMap(resolved.latitude, resolved.longitude, map);
		if (resolved === undefined || projected === undefined) {
			unplacedIds.push(node.id);
			continue;
		}
		places.set(node.id, { x: projected.x, y: projected.y, latitude: resolved.latitude, longitude: resolved.longitude, cellKey: resolved.cellKey });
		if (resolved.geojson !== undefined) {
			shapes.push({
				id: node.id,
				label: node.displayLabel ?? node.id,
				geojson: resolved.geojson,
				latitude: resolved.latitude,
				longitude: resolved.longitude,
				x: projected.x,
				y: projected.y,
			});
		}
		const bucket = resolved.cellKey.slice(0, Math.min(cellPrecision, resolved.cellKey.length));
		const members = cellMembers.get(bucket);
		if (members === undefined) cellMembers.set(bucket, [node.id]);
		else members.push(node.id);
	}

	const station = stationLayout(unplacedIds, map);
	for (const id of unplacedIds) {
		const slot = station.slots.get(id);
		if (slot !== undefined) places.set(id, { x: slot.x, y: slot.y, unplaced: true });
	}

	const density = densestFirst([...cellMembers].map(([cell, members]) => ({ cell, count: members.length, recordIds: [...members].sort() })));

	return { map, places, shapes, stationBounds: station.bounds, density };
}
