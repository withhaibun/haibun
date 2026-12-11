/**
 * Gantt calendar-axis mapping: time ⇄ world-x, in one place so the forward placement (recomputeGanttTargets) and the
 * inverse a drag relies on (a dropped bar's new x → its rescheduled time) can't drift. Pure arithmetic, unit-tested
 * without a scene.
 */
import { totalEffortMs } from "@haibun/core/lib/actuality/domains/record-time.js";
import type { GanttExtent } from "../machines/camera.js";

// Gantt sizing/layout constants (the gantt module owns them; the 3D paint + view import these from here).
export const GANTT_WORLD_W = 220; // the least world-units the calendar time axis spans
/** The world-units a day spans on the calendar, so a one-day bar holds its label and the days of a long span stay apart. */
export const GANTT_DAY_W = 80;
/** The rows a gantt's frame shows from its top, so a bar's label is readable; a reader pans down the rest. */
export const GANTT_FRAME_ROWS = 24;
export const GANTT_ROW_H = 14; // world-units between task rows
/** Where the calendar's ruler stands, a row above the first lane, and where its dates stand, a row above the ruler. */
export const GANTT_RULER_Y = GANTT_ROW_H;
export const GANTT_RULER_LABEL_Y = GANTT_RULER_Y + GANTT_ROW_H;
export const GANTT_BAR_H = 8; // duration-bar height (< GANTT_ROW_H so rows stay distinct)
export const GANTT_BAR_D = 6; // duration-bar depth: a genuine 3D box (orbits to real volume), not a flat slab
export const GANTT_MIN_BAR_W = 4; // floor so a zero/short-duration task still shows a clickable bar
export const GANTT_LABEL_MIN_W = 12; // the least world-units a bar's label is cut to, so a bar shorter than its name still shows its first letters, overflowing the bar
export const GANTT_LABEL_INSET = 2; // nudge the label in from the bar's start edge so the text stays inside the box
export const GANTT_GHOST_PAD = 1.5; // drag-outline grows the bar dims by this so the wireframe reads around (not on) the bar

/** The calendar's scale: its first time, its span in ms, and the world-units the span covers. */
const DAY_MS = 86400000;
export type GanttScale = { min: number; span: number; width: number };

/** A node's place on a calendar's plane: its lane (y) and its place on the time axis (z). */
export type TLanePlace = { y: number; z: number };
/** Where a task's bar is placed: y its lane, z the centre of its span on the time axis, zLen that span, and the times it covers.
 *  `laneGap` is the room on the time axis from this bar's end to where the next bar of its lane starts; the latest bar of a lane holds none. */
export type GanttTarget = TLanePlace & { zLen: number; start: number; end: number; dated: boolean; estimatedDuration?: string; laneGap?: number };

/** Returns what a calendar places: its scale, the rows it draws, how many of those no record dates, and the work their records estimate together. */
export const ganttPlacementOf = (
	scale: GanttScale | undefined,
	targets: ReadonlyMap<string, GanttTarget>,
): { scale?: GanttScale; count: number; undated: number; effortMs: number } => ({
	scale,
	count: targets.size,
	undated: [...targets.values()].filter((t) => !t.dated).length,
	effortMs: totalEffortMs([...targets.values()].flatMap(({ estimatedDuration }) => (estimatedDuration === undefined ? [] : [estimatedDuration]))),
});

/** A bar's place on the time axis as a view paints it: a bar shorter than the least length it paints spans that length. */
const drawnSpan = ({ y, z, zLen }: TLanePlace & { zLen: number }): { y: number; from: number; to: number } => {
	const half = Math.max(zLen, GANTT_MIN_BAR_W) / 2;
	return { y, from: z - half, to: z + half };
};

/** Returns the room on the time axis from each bar of `bars` to where the next bar of ITS LANE starts, in `bars`' order: the latest bar of
 *  a lane holds none, and bars that overlap hold a negative room. A bar's name that runs past its own bar is cut to this room, so it stops
 *  at the next bar rather than over it. */
export function laneGapsOf(bars: readonly (TLanePlace & { zLen: number })[]): (number | undefined)[] {
	const lanes = new Map<number, { at: number; from: number; to: number }[]>();
	bars.forEach((bar, at) => {
		const { y, from, to } = drawnSpan(bar);
		lanes.set(y, [...(lanes.get(y) ?? []), { at, from, to }]);
	});
	const gaps: (number | undefined)[] = new Array(bars.length).fill(undefined);
	for (const lane of lanes.values()) {
		const ordered = [...lane].sort((a, b) => a.from - b.from);
		for (const [at, bar] of ordered.entries()) {
			const next = ordered[at + 1];
			if (next !== undefined) gaps[bar.at] = next.from - bar.to;
		}
	}
	return gaps;
}

/** A mark placed on a lane: its lane (y) and the part of the time axis (z) it spans. */
type TLaneSpan = { y: number; zFrom: number; zTo: number };

/** The extent a camera frames over lane-placed marks: the centre of their lanes (y, screen-vertical) and of their span in
 *  time (z, screen-horizontal), and the half of each span, padded by `pad` so the outermost mark's label stays inside the
 *  frame. Null for a set without a mark. */
export function laneExtent(spans: Iterable<TLaneSpan>, pad: { lane: number; time: number }): GanttExtent | null {
	let minY = Infinity;
	let maxY = -Infinity;
	let minZ = Infinity;
	let maxZ = -Infinity;
	for (const { y, zFrom, zTo } of spans) {
		minY = Math.min(minY, y);
		maxY = Math.max(maxY, y);
		minZ = Math.min(minZ, zFrom);
		maxZ = Math.max(maxZ, zTo);
	}
	if (minY === Infinity) return null;
	return { cy: (minY + maxY) / 2, cz: (minZ + maxZ) / 2, halfH: Math.max((maxY - minY) / 2 + pad.lane, 1), halfW: Math.max((maxZ - minZ) / 2 + pad.time, 1) };
}

/** The extent a gantt's frame shows: the whole span in time, and its top `GANTT_FRAME_ROWS` rows, a window a reader pans down where the
 *  chart holds more, with a lane of room on the lane axis. */
export function ganttExtentOf(targets: Iterable<GanttTarget>): GanttExtent | null {
	const whole = laneExtent(
		[...targets].map(({ y, z, zLen }) => ({ y, zFrom: z - zLen / 2, zTo: z + zLen / 2 })),
		{ lane: GANTT_ROW_H, time: 0 },
	);
	if (whole === null) return null;
	// The frame holds the ruler's dates above the first lane, which a frame of the lanes' top part keeps in view.
	const top = Math.max(whole.cy + whole.halfH, GANTT_RULER_LABEL_Y + GANTT_ROW_H / 2);
	const bottom = Math.max(whole.cy - whole.halfH, top - GANTT_FRAME_ROWS * GANTT_ROW_H);
	return { ...whole, cy: (top + bottom) / 2, halfH: (top - bottom) / 2, ...(bottom > whole.cy - whole.halfH ? { window: true as const } : {}) };
}

/** The scale of a calendar from `min` to `max`: `GANTT_DAY_W` for each day, and `GANTT_WORLD_W` at least. */
export function ganttScale(min: number, max: number): GanttScale {
	const span = Math.max(max - min, 1);
	return { min, span, width: Math.max(GANTT_WORLD_W, (span / DAY_MS) * GANTT_DAY_W) };
}

/** A time (epoch ms) → its x on the calendar axis (origin-centred, spanning ±width/2). */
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
