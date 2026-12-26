/**
 * Lazy-loaded entry chunk for `VIEW.map`. Importing this module only when the reader opens the flat map keeps
 * `d3-geo`, `world-borders.ts`, `spatial-geometry.ts`, `spatial-projection.ts`, `spatial-placement.ts`,
 * `spatial-summary.ts`, and `MapOverlay` out of `shu-bundle.js` (0 bytes added to pages without a map) and
 * out of the initial `shu-polymorphic-graph-view.js` entry chunk.
 */
import { MapOverlay, type MapThree } from "./map-overlay.js";
import type { Obj3D } from "./enclosure.js";
import { resolveSpatialPlacement, unplacedIdsOf, type TSpatialDensityBucket, type TSpatialPlacement } from "../derivations/spatial-placement.js";
import { buildSpatialSummary, describeSpatialCell, MAX_SUMMARY_CELLS } from "../derivations/spatial-summary.js";
import { DEFAULT_FLAT_MAP, pickFlatMapShape } from "../derivations/spatial-projection.js";
import type { TBorderChoice } from "../domains/borders.js";
import { attributionOf } from "../derivations/world-lines.js";
import { extentCorners, type XYZ } from "../domains/graph-types.js";
import type { ISpatialSurface, TSpatialSurfaceFrame } from "./spatial-surface-host.js";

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

/** Returns the corners of the map, and of the station beside it where a record has no place, so a fit shows the whole map whichever records lie on it. */
export function mapBackdrop({ map, stationBounds: station }: Pick<TSpatialPlacement, "map" | "stationBounds">): XYZ[] {
	const corners = (x: [number, number], y: [number, number]): XYZ[] => extentCorners({ x: 0, y: 0, z: 0 }, { x, y, z: [0, 0] });
	const ofMap = corners([-map.width / 2, map.width / 2], [-map.height / 2, map.height / 2]);
	return station === undefined ? ofMap : [...ofMap, ...corners([station.xMin, station.xMax], [station.yMin, station.yMax])];
}

/** Constructs the flat map surface implementing `ISpatialSurface`. */
export function createMapSurface(deps: { three: () => MapThree | undefined; parent: () => Obj3D | undefined; laidOut: () => void }): ISpatialSurface {
	const overlay = new MapOverlay(deps);
	let lastPlacement: TSpatialPlacement | undefined;
	return {
		refresh(input): TSpatialSurfaceFrame {
			const placement = resolveSpatialPlacement(input.nodes, input.edges, input.catalog, { map: DEFAULT_FLAT_MAP });
			lastPlacement = placement;
			overlay.draw({
				palette: input.palette,
				borders: input.borders,
				map: placement.map,
				shapes: placement.shapes,
				selectedId: input.selectedId,
				stationBounds: placement.stationBounds,
				unplacedCount: unplacedIdsOf(placement.places).length,
			});
			return {
				backdrop: mapBackdrop(placement),
				places: placement.places,
				legend: mapLegendOf(placement.density, input.borders),
				summary: buildSpatialSummary(placement, input.selectedId, input.borders),
				hasPickableShapes: placement.shapes.length > 0,
			};
		},
		pickShape: (worldX, worldY) => (lastPlacement === undefined ? undefined : pickFlatMapShape(worldX, worldY, lastPlacement.shapes, lastPlacement.map)),
		labels: () => overlay.labels(),
		clear: () => {
			lastPlacement = undefined;
			overlay.clear();
		},
	};
}
