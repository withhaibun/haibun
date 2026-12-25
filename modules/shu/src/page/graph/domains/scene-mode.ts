/** The values a scene mode (`../ports.ts`) states: the options it settles, the place and the route it gives, what a drag of a bar would set, and
 *  what its axes mean to a reader. */
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TDrawnSummary } from "../derivations/effort-forecast.js";

/** The layout options a mode settles while it is active, over the reader's own choices. */
export type TViewForces = { grouped?: boolean; flatten?: boolean; labelAsZ?: boolean };

/** The place a mode gives a node: the {x, y} the force holds it at, and in a lane view its z along time. A free view gives none. */
export type TModePlace = { x: number; y: number; z?: number };

/** What a drag of a bar along time shows and would write: the bar's length along the axis, the start (epoch ms) it now stands at, and how
 *  far (ms) that is from the start its record states. */
export type TBarDrop = { zExtent: number; start: number; movedMs: number };

/** A day of a timeline's span, with the records placed at it. */
type TSpanEnd = { day: string; records: TRecordName[] };
/** What a timeline's axes mean, for the reader: the span its time axis covers, the rows it draws, those no record dates, which are placed
 *  after their prerequisites, and the finish the rows it holds forecast, each with the records it is read from. */
export type TTimelineLegend = { from: TSpanEnd; to: TSpanEnd; undated: TRecordName[] } & TDrawnSummary;
/** What a view states of its axes: a timeline's span, or the day a calendar that leaves repeats out draws them until, with the records that repeat. */
export type TAxisLegend = TTimelineLegend | { repeatsUntil: TSpanEnd };
