/**
 * Lazy-loaded entry chunk for `VIEW.globe`. Importing this module only when the reader opens the globe keeps
 * `globe-projection.ts`, `instanced-marks.ts`, `globe-overlay.ts`, `d3-geo`, and `world-borders.ts` out of
 * `shu-bundle.js` (0 bytes added to pages without a globe) and out of the initial `shu-polymorphic-graph-view.js` chunk.
 */
import { applyQuaternion, DEFAULT_GLOBE_RADIUS, globeGreatCircleArcSegments, latLonToSphere, quaternionFacingLatLon } from "../derivations/globe-projection.js";
import { extentCorners, IDENTITY_QUAT, type TQuat4, type XYZ } from "../domains/graph-types.js";
import type { TCellCount } from "../domains/scene-mode.js";
import { positionFromFields } from "@haibun/core/lib/records/derivations/spatial-cell.js";
import {
	densestFirst,
	resolveSpatialPlacement,
	unplacedIdsOf,
	type TSpatialCatalog,
	type TSpatialDensityBucket,
	type TSpatialEdgeInput,
	type TSpatialNodeInput,
	type TSpatialShape,
} from "../derivations/spatial-placement.js";
import { describeSpatialCell, formatLatLon, MAX_SUMMARY_CELLS } from "../derivations/spatial-summary.js";
import type { TBorderChoice } from "../domains/borders.js";
import { attributionOf } from "../derivations/world-lines.js";
import { READ_STATE } from "../domains/views.js";
import { LIFT } from "./basemap.js";
import { GlobeOverlay } from "./globe-overlay.js";
import { mapLegendOf } from "./map-surface.js";
import type { ISpatialSurface, TSpatialSurfaceFrame, TSurfaceParts } from "./spatial-surface-host.js";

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
	/** Whether `density` counts the store's records, or those the page has loaded. */
	readonly countsStore: boolean;
};

export type TGlobePlaceOptions = {
	readonly anchorId?: string | null;
	readonly radius?: number;
	/** The store's count of each cell. Without it, the columns count the records the page has loaded. */
	readonly cells?: readonly TCellCount[] | undefined;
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

/** Returns the store's cells, each with the loaded records that its count includes: those that state a position of their own, and not those placed by their location or their shape. */
function storeDensity(
	cells: readonly TCellCount[],
	loaded: readonly TSpatialDensityBucket[],
	nodes: readonly TSpatialNodeInput[],
	catalog: TSpatialCatalog,
): TSpatialDensityBucket[] {
	const counted = new Set(nodes.filter(({ type, properties }) => positionFromFields(properties, catalog.typeMeta(type)?.rels) !== undefined).map(({ id }) => id));
	const loadedIn = new Map(loaded.map(({ cell, recordIds }) => [cell, recordIds.filter((id) => counted.has(id))]));
	return densestFirst(cells.map(({ cell, count }) => ({ cell, count, recordIds: loadedIn.get(cell) ?? [] })));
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

	const density = options.cells === undefined ? base.density : storeDensity(options.cells, base.density, nodes, catalog);
	const arcSegments = buildReadableArcSegments(edges, placedCoords, radius);
	return { radius, rotation, places, shapes: base.shapes, arcSegments, density, countsStore: options.cells !== undefined };
}

/** Builds the deterministic accessible text summary for a globe placement and selected record. */
export function buildGlobeSummary(placement: TGlobePlacement, selectedId: string | null, borders: TBorderChoice): string {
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
		const countLabel = placement.countsStore ? `${total} total` : `${total} of loaded records`;
		lines.push(`Areas (${countLabel}): ${parts.join("; ")}.`);
	}
	lines.push(attributionOf(borders));
	return lines.join(" ");
}

/** Returns the corners of the box around the globe, so a fit shows the whole globe whichever records lie on it. */
export const globeBackdrop = (radius: number): XYZ[] => extentCorners({ x: 0, y: 0, z: 0 }, { x: [-radius, radius], y: [-radius, radius], z: [-radius, radius] });

/** Constructs the globe surface implementing `ISpatialSurface`. */
export function createGlobeSurface(deps: TSurfaceParts): ISpatialSurface {
	const overlay = new GlobeOverlay(deps);
	return {
		refresh(input): TSpatialSurfaceFrame {
			const placement = resolveGlobePlacement(input.nodes, input.edges, input.catalog, { anchorId: input.selectedId, cells: input.cells });
			overlay.draw({
				palette: input.palette,
				borders: input.borders,
				radius: placement.radius,
				rotation: placement.rotation,
				shapes: placement.shapes,
				selectedId: input.selectedId,
				arcSegments: placement.arcSegments,
				density: placement.density,
				unplacedCount: unplacedIdsOf(placement.places).length,
				xrPresenting: input.xrPresenting,
			});
			return {
				backdrop: globeBackdrop(placement.radius),
				places: placement.places,
				legend: mapLegendOf(placement.density, input.borders),
				summary: buildGlobeSummary(placement, input.selectedId, input.borders),
				rotation: placement.rotation,
				hasPickableShapes: false,
				groundRadius: placement.radius * (1 + LIFT.ground),
			};
		},
		labels: () => overlay.labels(),
		turn: () => overlay.turn(),
		leave: () => overlay.leave(),
		clear: () => overlay.clear(),
	};
}
