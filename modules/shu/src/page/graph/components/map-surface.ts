/**
 * Lazy-loaded entry chunk for `VIEW.map`. Importing this module only when the reader opens the flat map keeps
 * `d3-geo`, `world-borders.ts`, `spatial-geometry.ts`, `spatial-projection.ts`, `spatial-placement.ts`,
 * `spatial-summary.ts`, and `MapOverlay` out of `shu-bundle.js` (0 bytes added to pages without a map) and
 * out of the initial `shu-polymorphic-graph-view.js` entry chunk.
 */
import { MapOverlay, type MapThree, type TMapOverlayDraw } from "./map-overlay.js";
import type { Obj3D } from "./enclosure.js";
import { resolveSpatialPlacement, type TSpatialCatalog, type TSpatialEdgeInput, type TSpatialNodeInput, type TSpatialPlacement } from "../derivations/spatial-placement.js";
import { buildSpatialSummary, describeSpatialCell, MAX_SUMMARY_CELLS } from "../derivations/spatial-summary.js";
import { DEFAULT_FLAT_MAP, pickFlatMapShape, type TFlatMapOptions } from "../derivations/spatial-projection.js";
import { WORLD_BORDERS_ATTRIBUTION } from "../domains/world-borders.js";

/** One density cell prepared for `axisLegend`, carrying human-readable coordinates and member record IDs. */
export type TMapLegendCell = { readonly cell: string; readonly label: string; readonly recordIds: readonly string[] };

/** Capped legend data emitted by the lazy map chunk so `scene-mode.ts` never imports `spatial-summary.ts` or `world-borders.ts`. */
export type TMapLegendData = { readonly cells: readonly TMapLegendCell[]; readonly omittedCells: number; readonly attribution: string };

export type TMapSurface = {
	place(nodes: readonly TSpatialNodeInput[], edges: readonly TSpatialEdgeInput[], catalog: TSpatialCatalog, map?: TFlatMapOptions): TSpatialPlacement;
	summary(placement: TSpatialPlacement, selectedId: string | null): string;
	legend(placement: TSpatialPlacement): TMapLegendData;
	draw(options: TMapOverlayDraw): void;
	pickShape(worldX: number, worldY: number, shapes: TSpatialPlacement["shapes"], map?: TFlatMapOptions): string | undefined;
	labels(): ReturnType<MapOverlay["labels"]>;
	clear(): void;
};

/** Constructs the flat map surface bound to the scene's `super-three` and parent container. */
export function createMapSurface(deps: { three: () => MapThree | undefined; parent: () => Obj3D | undefined; laidOut: () => void }): TMapSurface {
	const overlay = new MapOverlay(deps);
	return {
		place: (nodes, edges, catalog, map = DEFAULT_FLAT_MAP) => resolveSpatialPlacement(nodes, edges, catalog, { map }),
		summary: (placement, selectedId) => buildSpatialSummary(placement, selectedId),
		legend: (placement) => {
			const shown = placement.density.slice(0, MAX_SUMMARY_CELLS);
			return {
				cells: shown.map(({ cell, recordIds }) => ({ cell, label: describeSpatialCell(cell), recordIds })),
				omittedCells: Math.max(0, placement.density.length - shown.length),
				attribution: WORLD_BORDERS_ATTRIBUTION,
			};
		},
		draw: (options) => overlay.draw(options),
		pickShape: (worldX, worldY, shapes, map = DEFAULT_FLAT_MAP) => pickFlatMapShape(worldX, worldY, shapes, map),
		labels: () => overlay.labels(),
		clear: () => overlay.clear(),
	};
}
