/**
 * Lazy-loaded entry chunk for `VIEW.globe`. Importing this module only when the reader opens the globe keeps
 * `globe-projection.ts`, `instanced-marks.ts`, `globe-overlay.ts`, `d3-geo`, and `world-borders.ts` out of
 * `shu-bundle.js` (0 bytes added to pages without a globe) and out of the initial `shu-polymorphic-graph-view.js` chunk.
 */
import { applyQuaternion, DEFAULT_GLOBE_RADIUS, globeGreatCircleArcSegments, IDENTITY_QUAT, latLonToSphere, quaternionFacingLatLon } from "../derivations/globe-projection.js";
import {
	resolveSpatialPlacement,
	unplacedIdsOf,
	type TSpatialCatalog,
	type TSpatialDensityBucket,
	type TSpatialEdgeInput,
	type TSpatialNodeInput,
	type TSpatialShape,
} from "../derivations/spatial-placement.js";
import { describeSpatialCell, formatLatLon, MAX_SUMMARY_CELLS } from "../derivations/spatial-summary.js";
import { WORLD_BORDERS_ATTRIBUTION } from "../domains/world-borders.js";
import { READ_STATE } from "../domains/views.js";
import type { Obj3D } from "./enclosure.js";
import { GlobeOverlay, type GlobeThree, type TGlobeOverlayDraw } from "./globe-overlay.js";
import type { TQuat4 } from "./instanced-marks.js";
import type { TMapLegendData } from "./map-surface.js";

/** One placed or unplaced node on the 3D globe (after applying `rotation` so `anchorId` faces `+z`). */
export type TGlobeNodePlace =
	| { readonly x: number; readonly y: number; readonly z: number; readonly latitude: number; readonly longitude: number; readonly cellKey: string; readonly unplaced?: undefined }
	| { readonly x: number; readonly y: number; readonly z: number; readonly unplaced: true };

/** Full placement result consumed by `GlobeMode`, `GlobeOverlay`, and the accessible text summary. */
export type TGlobePlacement = {
	readonly radius: number;
	readonly rotation: TQuat4;
	readonly places: ReadonlyMap<string, TGlobeNodePlace>;
	readonly shapes: readonly TSpatialShape[];
	readonly arcSegments: readonly number[];
	readonly density: readonly TSpatialDensityBucket[];
};

export type TGlobePlaceOptions = {
	readonly anchorId?: string | null;
	readonly radius?: number;
	/** Optional pre-aggregated density buckets from the store (for tens of thousands of records). */
	readonly densityBuckets?: readonly TSpatialDensityBucket[];
};

export type TGlobeSurface = {
	place(nodes: readonly TSpatialNodeInput[], edges: readonly TSpatialEdgeInput[], catalog: TSpatialCatalog, options?: TGlobePlaceOptions): TGlobePlacement;
	summary(placement: TGlobePlacement, selectedId: string | null): string;
	legend(placement: TGlobePlacement): TMapLegendData;
	draw(options: TGlobeOverlayDraw): void;
	setRotation(rotation: TQuat4): void;
	labels(): ReturnType<GlobeOverlay["labels"]>;
	readonly drawnCellCount: number;
	readonly drawnRecordCount: number;
	clear(): void;
};

const STATION_GAP = 24;
const STATION_ROW_H = 14;
const STATION_COLS = 2;
const STATION_COL_W = 42;

/** Builds great-circle arc segments strictly between edges whose visible endpoints are BOTH placed on the globe. */
export function buildReadableArcSegments(
	edges: readonly TSpatialEdgeInput[],
	placedCoords: ReadonlyMap<string, { readonly latitude: number; readonly longitude: number }>,
	radius: number = DEFAULT_GLOBE_RADIUS,
): number[] {
	const seen = new Set<string>();
	const segments: number[] = [];
	for (const edge of edges) {
		if (edge.from === edge.to) continue;
		const from = placedCoords.get(edge.from);
		const to = placedCoords.get(edge.to);
		if (from === undefined || to === undefined) continue;
		const pairKey = edge.from < edge.to ? `${edge.from}\u0000${edge.to}` : `${edge.to}\u0000${edge.from}`;
		if (seen.has(pairKey)) continue;
		seen.add(pairKey);
		segments.push(...globeGreatCircleArcSegments(from.latitude, from.longitude, to.latitude, to.longitude, radius));
	}
	return segments;
}

/** Places all visible nodes on the unit-rotated sphere, builds arcs only between readable places, and arranges unplaced records beside the globe. */
export function resolveGlobePlacement(
	nodes: readonly TSpatialNodeInput[],
	edges: readonly TSpatialEdgeInput[],
	catalog: TSpatialCatalog,
	options: TGlobePlaceOptions = {},
): TGlobePlacement {
	const radius = options.radius ?? DEFAULT_GLOBE_RADIUS;
	const base = resolveSpatialPlacement(nodes, edges, catalog);

	const placedCoords = new Map<string, { readonly latitude: number; readonly longitude: number; readonly cellKey: string }>();
	for (const [id, p] of base.places) {
		if (p.unplaced !== true) placedCoords.set(id, { latitude: p.latitude, longitude: p.longitude, cellKey: p.cellKey });
	}

	const anchorPos = options.anchorId != null ? placedCoords.get(options.anchorId) : undefined;
	const rotation = anchorPos === undefined ? IDENTITY_QUAT : quaternionFacingLatLon(anchorPos.latitude, anchorPos.longitude);

	const places = new Map<string, TGlobeNodePlace>();
	for (const [id, coords] of placedCoords) {
		const rotated = applyQuaternion(rotation, latLonToSphere(coords.latitude, coords.longitude, radius));
		places.set(id, { x: rotated.x, y: rotated.y, z: rotated.z, latitude: coords.latitude, longitude: coords.longitude, cellKey: coords.cellKey });
	}

	const unplacedIds = unplacedIdsOf(base.places);
	for (let i = 0; i < unplacedIds.length; i += 1) {
		const id = unplacedIds[i];
		if (id === undefined) continue;
		const col = i % STATION_COLS;
		const row = Math.floor(i / STATION_COLS);
		places.set(id, { x: radius + STATION_GAP + col * STATION_COL_W, y: radius * 0.6 - row * STATION_ROW_H, z: 0, unplaced: true });
	}

	const density = options.densityBuckets ?? base.density;
	const arcSegments = buildReadableArcSegments(edges, placedCoords, radius);
	return { radius, rotation, places, shapes: base.shapes, arcSegments, density };
}

/** Builds the deterministic accessible text summary for a globe placement and selected record. */
export function buildGlobeSummary(placement: TGlobePlacement, selectedId: string | null): string {
	const lines: string[] = [];
	const unplacedCount = unplacedIdsOf(placement.places).length;
	const placedCount = placement.places.size - unplacedCount;
	const shapeCount = placement.shapes.length;
	lines.push(
		`Globe: ${placedCount} placed ${placedCount === 1 ? "record" : "records"}${
			shapeCount > 0 ? `, ${shapeCount} ${shapeCount === 1 ? "region" : "regions"}` : ""
		}, ${unplacedCount} ${READ_STATE.outOfPicture}.`,
	);
	if (selectedId !== null) {
		const place = placement.places.get(selectedId);
		if (place === undefined || place.unplaced === true) {
			lines.push(`Selected record: ${READ_STATE.outOfPicture}.`);
		} else {
			lines.push(`Selected record: ${formatLatLon(place.latitude, place.longitude)}.`);
		}
	}
	const shown = placement.density.slice(0, MAX_SUMMARY_CELLS);
	if (shown.length > 0) {
		const total = placement.density.reduce((sum, b) => sum + b.count, 0);
		const parts = shown.map(({ cell, count }) => `${describeSpatialCell(cell)}: ${count}`);
		const omitted = placement.density.length - shown.length;
		if (omitted > 0) parts.push(`and ${omitted} more ${omitted === 1 ? "area" : "areas"}`);
		lines.push(`Areas (${total} total): ${parts.join("; ")}.`);
	}
	lines.push(WORLD_BORDERS_ATTRIBUTION);
	return lines.join(" ");
}

/** Constructs the globe surface bound to the scene's `super-three` and parent container. */
export function createGlobeSurface(deps: { three: () => GlobeThree | undefined; parent: () => Obj3D | undefined; laidOut: () => void }): TGlobeSurface {
	const overlay = new GlobeOverlay(deps);
	return {
		place: (nodes, edges, catalog, options) => resolveGlobePlacement(nodes, edges, catalog, options),
		summary: (placement, selectedId) => buildGlobeSummary(placement, selectedId),
		legend: (placement) => {
			const shown = placement.density.slice(0, MAX_SUMMARY_CELLS);
			return {
				cells: shown.map(({ cell, recordIds }) => ({ cell, label: describeSpatialCell(cell), recordIds })),
				omittedCells: Math.max(0, placement.density.length - shown.length),
				attribution: WORLD_BORDERS_ATTRIBUTION,
			};
		},
		draw: (options) => overlay.draw(options),
		setRotation: (rotation) => overlay.setRotation(rotation),
		labels: () => overlay.labels(),
		get drawnCellCount() {
			return overlay.drawnCellCount;
		},
		get drawnRecordCount() {
			return overlay.drawnRecordCount;
		},
		clear: () => overlay.clear(),
	};
}
