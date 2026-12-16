/**
 * Timeline-axis mapping: time ⇄ world-z, in one place so the forward placement (the interval model's timeline) and the
 * inverse a drag relies on (a dropped bar's new z → its rescheduled time) can't drift. Pure arithmetic, unit-tested
 * without a scene.
 */
import { ENCLOSURE_PAD, ENCLOSURE_TITLE_BAND } from "./grouping.js";
import { DAY_MS } from "@haibun/core/lib/actuality/domains/record-time.js";

// Gantt sizing/layout constants (the gantt module owns them; the 3D paint + view import these from here).
export const GANTT_WORLD_W = 220; // the least world-units the timeline's time axis spans
/** The world-units a day spans on the timeline, so a one-day bar holds its label and the days of a long span stay apart. */
export const GANTT_DAY_W = 80;
/** The rows a gantt's frame shows from its top, so a bar's label is readable; a reader pans down the rest. */
export const GANTT_FRAME_ROWS = 24;
export const GANTT_ROW_H = 14; // world-units between task rows: a mark on a row is centred on it and at most GANTT_BAR_H tall
/** Where the ruler stands, a row above the first lane, and where its dates stand, a row above the ruler. */
export const GANTT_RULER_Y = GANTT_ROW_H;
export const GANTT_RULER_LABEL_Y = GANTT_RULER_Y + GANTT_ROW_H;
export const GANTT_BAR_H = 8; // duration-bar height (< GANTT_ROW_H so rows stay distinct)
/** The reach of a section's box above its first row's centre, and below its last's: half a row's mark and the box's margin. */
export const GANTT_SECTION_REACH = GANTT_BAR_H / 2 + ENCLOSURE_PAD;
/** The world-units from the last row of a section to the first of the next, which hold both boxes' reach and the next one's title. */
export const GANTT_SECTION_GAP = GANTT_SECTION_REACH * 2 + ENCLOSURE_TITLE_BAND;
export const GANTT_BAR_D = 6; // duration-bar depth: a genuine 3D box (orbits to real volume), not a flat slab
export const GANTT_MIN_BAR_W = 4; // floor so a zero/short-duration task still shows a clickable bar
export const GANTT_LABEL_INSET = 2; // nudge the label in from the bar's start edge so the text stays inside the box
export const GANTT_GHOST_PAD = 1.5; // drag-outline grows the bar dims by this so the wireframe reads around (not on) the bar

/** The timeline's scale: its first time, its span in ms, and the world-units the span covers. */
export type GanttScale = { min: number; span: number; width: number };

/** The scale of a timeline from `min` to `max`: `GANTT_DAY_W` for each day, and `GANTT_WORLD_W` at least. */
export function ganttScale(min: number, max: number): GanttScale {
	const span = Math.max(max - min, 1);
	return { min, span, width: Math.max(GANTT_WORLD_W, (span / DAY_MS) * GANTT_DAY_W) };
}

/** A time (epoch ms) → its x on the timeline's axis (origin-centred, spanning ±width/2). */
export const timeToGanttX = (timeMs: number, scale: GanttScale): number => ((timeMs - scale.min) / scale.span - 0.5) * scale.width;

/** Inverse: a bar's centre x + its world width → the [start, end] it now covers, preserving the width as elapsed time. */
export function ganttBarSpan(centerX: number, barWidth: number, scale: GanttScale): { start: number; end: number } {
	const durMs = (barWidth / scale.width) * scale.span;
	const midMs = scale.min + (centerX / scale.width + 0.5) * scale.span;
	return { start: Math.round(midMs - durMs / 2), end: Math.round(midMs + durMs / 2) };
}

export type GanttTick = { ms: number; z: number; label: string };
const TARGET_TICKS = 8; // aim for roughly this many marks across the span

/** Calendar tick marks across the gantt time axis: a step sized to the span (so a drag has a date reference), each
 *  tick's epoch-ms, its z on the axis, and a short label. Day/week steps align to UTC midnight + label MM-DD; month/
 *  quarter/year steps walk the calendar (UTC, without drift) + label YYYY-MM. */
export function ganttAxisTicks(scale: GanttScale): GanttTick[] {
	const { min, span } = scale;
	const end = min + span;
	const ticks: GanttTick[] = [];
	const add = (ms: number, label: string): void => {
		ticks.push({ ms, z: timeToGanttX(ms, scale), label });
	};
	const dayStep = [1, 2, 7, 14].find((d) => span / (d * DAY_MS) <= TARGET_TICKS);
	if (dayStep) {
		for (let ms = Math.ceil(min / DAY_MS) * DAY_MS; ms <= end; ms += dayStep * DAY_MS) add(ms, new Date(ms).toISOString().slice(5, 10));
		return ticks;
	}
	const monthsPerStep = span / (30 * DAY_MS) <= TARGET_TICKS ? 1 : span / (91 * DAY_MS) <= TARGET_TICKS ? 3 : 12;
	const d = new Date(min);
	let cur = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
	if (cur < min) cur = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); // first whole month boundary at/after min
	while (cur <= end) {
		const c = new Date(cur);
		add(cur, c.toISOString().slice(0, 7));
		cur = Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + monthsPerStep, 1);
	}
	return ticks;
}
