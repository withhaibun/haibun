/**
 * Which paint view-types a graph carries, derived from the rels its nodes declare. A paint is offered alongside the
 * layout view-types (force / left-right / top-down) only when the data is under the upper concepts that paint reads
 * start-time rels ⇒ Gantt. The graph views (3D and overview) read this to populate their view-type control and to
 * render the chosen paint inline. As map/image/mesh paints land, they register here under their own upper concepts.
 */
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { isGanttable, type TStatesOf } from "./gantt-model.js";

type TPaintView = { id: string; label: string };

/** Paint view-types the data supports, offered in the graph's view-type control alongside the layout choices (force /
 *  left-right / top-down). Each is a layout the graph morphs into in place, start-time data or tasks ⇒ the gantt layout. */
export function availablePaints(quads: TQuad[], relOf: (predicate: string, graph: string) => string, statesOf: TStatesOf): TPaintView[] {
	const paints: TPaintView[] = [];
	if (isGanttable(quads, relOf, statesOf)) paints.push({ id: "gantt", label: "Gantt" });
	return paints;
}
