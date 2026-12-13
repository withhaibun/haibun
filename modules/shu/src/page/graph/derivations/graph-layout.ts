/**
 * The backend-neutral LAYOUT pass: resolve marks' declared LayoutRoles into placements (each node's position) + any
 * axis adornment, sharing one scale across all nodes of a role. Pure, same marks in, same scene out, so the 3D
 * and SVG paints place marks identically and can't drift. Position + size are HERE (in the placement), not on the
 * mark: the presenter declares a node's role (e.g. its time span); this pass turns the whole set into coordinates.
 *
 * - `free`  → without a placement: the force layout owns x/y, z is the recorded-time depth (the view's default); beside
 *             `time` marks, a lane of its section at the axis start, so a calendar keeps every node on its plane.
 * - `time`  → one shared calendar scale across every time-role node → a lane y, a z centre, a duration zExtent, plus a
 *             ruler adornment. (Reproduces the gantt layout, now driven by the marks rather than a private path.)
 * - `xyz`   → explicit coordinates, pinned as given.
 * - `geo`   → a naive equirectangular placement (lon→x, lat→y); a real map paint can refine the projection later.
 */
import type { LayoutRole } from "../domains/graph-scene.js";
import { timeToGanttX, ganttAxisTicks, ganttScale, GANTT_ROW_H, GANTT_RULER_Y, GANTT_SECTION_GAP, GANTT_SECTION_REACH, type GanttScale, type GanttTick } from "./gantt-layout.js";

/** The slice of a node the layout needs: its identity + declared role. A NodeMark satisfies this. */
type LayoutItem = { id: string; role: LayoutRole };

/** Where a node is placed. Undefined dims fall back to the view's default (force x/y, recorded-time z). `zExtent` is the
 *  mark's length along z (a calendar bar's duration in world units), consumed only by length-bearing marks (box). */
export type Placement = { x?: number; y?: number; z?: number; zExtent?: number };
/** A backend-neutral view adornment (drawn once per layout, not per node). The calendar ruler: a baseline along z with
 *  calendar tick marks, just above the first lane, and the heading of each section, at the height its title stands above its first mark. Null when the
 *  layout doesn't have an axis to draw. */
export type Adornment = { kind: "calendar-axis"; baseY: number; zMin: number; zMax: number; ticks: GanttTick[]; sections: { y: number; title: string }[] } | null;
/** Returns whether the picture draws a box around each group: where the layout places nodes in groups, and where a calendar sections its
 *  rows by the same groups, so one group mechanism draws them in every view. */
export const drawsGroups = (grouped: boolean, adornment: Adornment): boolean => grouped || (adornment?.sections.length ?? 0) > 0;
type LayoutResult = { placements: Map<string, Placement>; scale?: GanttScale; adornment: Adornment };

const GEO_DEG_TO_WORLD = 2; // naive equirectangular scale until a real map projection lands

type TimeItem = { id: string; role: Extract<LayoutRole, { kind: "time" }> };
type FreeItem = { id: string; role: Extract<LayoutRole, { kind: "free" }> };

export function computeLayout(items: ReadonlyArray<LayoutItem>): LayoutResult {
	const placements = new Map<string, Placement>();
	for (const m of items) {
		if (m.role.kind === "xyz") placements.set(m.id, { x: m.role.x, y: m.role.y, z: m.role.z });
		else if (m.role.kind === "geo") placements.set(m.id, { x: m.role.lon * GEO_DEG_TO_WORLD, y: m.role.lat * GEO_DEG_TO_WORLD });
	}
	// Calendar: one scale across all time-role items, a lane each. Every node it shows, with a time or without one, is grouped by section,
	// in the order of each section's first start, the sections without a time after those with one. Within a section the timed nodes come
	// by start and id, then the others by id at the axis start. A section's first row stands `GANTT_SECTION_GAP` below the row before it,
	// which holds the boxes' margins and the section's title, so no title is drawn over a node.
	const timed = items.filter((m): m is TimeItem => m.role.kind === "time").sort((a, b) => a.role.start - b.role.start || a.id.localeCompare(b.id));
	if (timed.length === 0) return { placements, adornment: null };
	const rows = [...timed, ...items.filter((m): m is FreeItem => m.role.kind === "free").sort((a, b) => a.id.localeCompare(b.id))];
	const sectionOrder = [...new Set(rows.map((m) => m.role.section?.id))];
	rows.sort((a, b) => sectionOrder.indexOf(a.role.section?.id) - sectionOrder.indexOf(b.role.section?.id));
	const scale = ganttScale(Math.min(...timed.map((m) => m.role.start)), Math.max(...timed.map((m) => m.role.end)));
	const zMin = timeToGanttX(scale.min, scale);
	const sections: { y: number; title: string }[] = [];
	let y = 0;
	rows.forEach((m, i) => {
		const section = m.role.section;
		const heads = section !== undefined && section.id !== rows[i - 1]?.role.section?.id;
		if (heads) y -= GANTT_SECTION_GAP;
		else if (i > 0) y -= GANTT_ROW_H;
		if (heads) sections.push({ y: y + GANTT_SECTION_REACH, title: section.title });
		if (m.role.kind === "free") placements.set(m.id, { x: 0, y, z: zMin });
		else placements.set(m.id, { x: 0, y, z: timeToGanttX((m.role.start + m.role.end) / 2, scale), zExtent: ((m.role.end - m.role.start) / scale.span) * scale.width });
	});
	return {
		placements,
		scale,
		adornment: { kind: "calendar-axis", baseY: GANTT_RULER_Y, zMin, zMax: timeToGanttX(scale.min + scale.span, scale), ticks: ganttAxisTicks(scale), sections },
	};
}
