/**
 * Human-readable, capped accessible text summary for `VIEW.map`.
 * Formats each density bucket from core's `cellBoundsOf` as degrees north/south and east/west (never raw geohash codes),
 * caps the number of listed areas, reports unlocated and hidden-place records identically under `READ_STATE.noCoordinates`,
 * and states the source of its lines and whose borders it draws (`attributionOf`).
 */
import { cellBoundsOf } from "@haibun/core/lib/records/derivations/spatial-cell.js";
import { READ_STATE } from "../domains/views.js";
import type { TBorderChoice } from "../domains/borders.js";
import { PROJECTION_LABELS } from "../domains/projections.js";
import { attributionOf } from "./world-lines.js";
import { unplacedIdsOf, type TSpatialPlacement } from "./spatial-placement.js";

/** Maximum number of density areas listed in the accessible summary. */
export const MAX_SUMMARY_CELLS = 12 as const;

/** Formats a WGS84 `(latitude, longitude)` pair in human-readable degrees. */
export function formatLatLon(latitude: number, longitude: number): string {
	const lat = `${Math.abs(latitude).toFixed(1)}°${latitude >= 0 ? "N" : "S"}`;
	const lon = `${Math.abs(longitude).toFixed(1)}°${longitude >= 0 ? "E" : "W"}`;
	return `${lat}, ${lon}`;
}

/** Formats a cell key's center as human-readable coordinates using core's `cellBoundsOf`. */
export function describeSpatialCell(cell: string): string {
	const b = cellBoundsOf(cell);
	return formatLatLon((b.south + b.north) / 2, (b.west + b.east) / 2);
}

/** Builds the deterministic accessible text summary for a flat map placement and selected record. */
export function buildSpatialSummary(placement: TSpatialPlacement, selectedId: string | null, borders: TBorderChoice): string {
	const lines: string[] = [];
	const unplacedCount = unplacedIdsOf(placement.places).length;
	const placedCount = placement.places.size - unplacedCount;
	const shapeCount = placement.shapes.length;
	lines.push(
		`Flat map (${PROJECTION_LABELS[placement.map.projection]}): ${placedCount} placed ${placedCount === 1 ? "record" : "records"}${
			shapeCount > 0 ? `, ${shapeCount} ${shapeCount === 1 ? "region" : "regions"}` : ""
		}, ${unplacedCount} with ${READ_STATE.noCoordinates}.`,
	);

	if (selectedId !== null) {
		const place = placement.places.get(selectedId);
		if (place === undefined || place.unplaced === true) {
			lines.push(`Selected record: ${READ_STATE.noCoordinates}.`);
		} else {
			lines.push(`Selected record: ${formatLatLon(place.latitude, place.longitude)}.`);
		}
	}

	const shown = placement.density.slice(0, MAX_SUMMARY_CELLS);
	if (shown.length > 0) {
		const parts = shown.map(({ cell, count }) => `${describeSpatialCell(cell)}: ${count}`);
		const omitted = placement.density.length - shown.length;
		if (omitted > 0) parts.push(`and ${omitted} more ${omitted === 1 ? "area" : "areas"}`);
		lines.push(`Areas: ${parts.join("; ")}.`);
	}

	lines.push(attributionOf(borders));
	return lines.join(" ");
}
