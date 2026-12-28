/**
 * Lazy-loaded entry chunk for `VIEW.map`. Importing this module only when the reader opens the flat map keeps
 * `d3-geo`, `world-borders.ts`, `spatial-geometry.ts`, `spatial-projection.ts`, `spatial-placement.ts`,
 * `spatial-summary.ts`, and `MapOverlay` out of `shu-bundle.js` (0 bytes added to pages without a map) and
 * out of the initial `shu-polymorphic-graph-view.js` entry chunk.
 */
import { MapOverlay } from "./map-overlay.js";
import { resolveSpatialPlacement, unplacedIdsOf, type TSpatialDensityBucket } from "../derivations/spatial-placement.js";
import { buildSpatialSummary, describeSpatialCell, MAX_SUMMARY_CELLS } from "../derivations/spatial-summary.js";
import { flatMapOf, pickFlatMapShape, type TFlatMap } from "../derivations/spatial-projection.js";
import type { TBorderChoice } from "../domains/borders.js";
import { attributionOf } from "../derivations/world-lines.js";
import { extentCorners, type XYZ } from "../domains/graph-types.js";
import type { ISpatialSurface, TSpatialSurfaceFrame, TSurfaceParts } from "./spatial-surface-host.js";

/** One density cell prepared for `axisLegend`: its rounded coordinates, its count of records, and the loaded records it holds. */
export type TMapLegendCell = { readonly cell: string; readonly label: string; readonly count: number; readonly recordIds: readonly string[] };

/** Capped legend data emitted by the lazy map chunk so `scene-mode.ts` never imports `spatial-summary.ts` or `world-borders.ts`. */
export type TMapLegendData = { readonly cells: readonly TMapLegendCell[]; readonly omittedCells: number; readonly attribution: string };

/** Returns the legend of the density cells of a map or a globe: the first `MAX_SUMMARY_CELLS`, and how many it leaves out. */
export const mapLegendOf = (density: readonly TSpatialDensityBucket[], borders: TBorderChoice): TMapLegendData => ({
	cells: density.slice(0, MAX_SUMMARY_CELLS).map(({ cell, count, recordIds }) => ({ cell, label: describeSpatialCell(cell), count, recordIds })),
	omittedCells: Math.max(0, density.length - MAX_SUMMARY_CELLS),
	attribution: attributionOf(borders),
});

/** Returns the corners of the map, so a fit shows the whole of it whichever records lie on it. */
export const mapBackdrop = ({ width, height }: TFlatMap): XYZ[] => extentCorners({ x: 0, y: 0, z: 0 }, { x: [-width / 2, width / 2], y: [-height / 2, height / 2], z: [0, 0] });

/** Constructs the flat map surface implementing `ISpatialSurface`. */
export function createMapSurface(deps: TSurfaceParts): ISpatialSurface {
	const overlay = new MapOverlay(deps);
	return {
		place(input): TSpatialSurfaceFrame {
			const placement = resolveSpatialPlacement(input.nodes, input.edges, input.catalog, { map: flatMapOf(input.projection) });
			const { map, shapes, places, stationBounds } = placement;
			const { palette, borders, selectedId } = input;
			return {
				draw: () => overlay.draw({ palette, borders, map, shapes, selectedId, stationBounds, unplacedCount: unplacedIdsOf(places).length, pictures: input.pictures }),
				backdrop: mapBackdrop(map),
				places,
				legend: mapLegendOf(placement.density, borders),
				summary: buildSpatialSummary(placement, selectedId, borders),
				shapeAt: (worldX, worldY) => pickFlatMapShape(worldX, worldY, shapes, map),
			};
		},
		labels: () => overlay.labels(),
		leave: () => overlay.leave(),
		clear: () => overlay.clear(),
	};
}
