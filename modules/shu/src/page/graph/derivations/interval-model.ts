/**
 * The interval model: where a lane view places each record it draws. A lane view draws its records on one plane, a lane for each row
 * across y and time along z, as the layouts of time a reader knows: a timeline, which gives each record a lane of its own and places a
 * task's bar on a linear calendar; a calendar, which gives each week a row and places each record on the column of its day; and lifelines,
 * which give each actor a lane and place each record against the actor it names, one row after another in the order records were made. Both state the same parts: each record's place and the length of its mark along time, the
 * order a reader reads the records in, the lanes an actor heads, the edges the layout draws, and the scale, ruler and extent of the plane.
 * The 3D scene, the headless scene, the camera and the accessible reading read these parts, so they can't disagree about where a record is.
 * Pure: unit-tested without a scene.
 */
import { itemAt, valueAt } from "@haibun/core/lib/domains/item-at.js";
import { LinkRelations, isSubPropertyOf } from "@haibun/core/lib/domains/link-relations.js";
import type { GanttExtent } from "../machines/camera.js";
import type { TLaneSection, TMarkRepeat } from "../domains/graph-scene.js";
import { HYPERMEDIA_ROLE_REL_KEY, type GraphModel } from "../../../domains/graph-model.js";
import { linkKey } from "./model-hash.js";
import { labelHalfWidth } from "./layout-forces.js";
import { orderTimeOf } from "./time-axis.js";
import { DAY_MS } from "@haibun/core/lib/actuality/domains/record-time.js";
import { occurrencesOf } from "@haibun/core/lib/records/derivations/schedule-occurrences.js";
import { ISO_WEEKDAYS } from "../../derivations/time-format.js";
import type { TGanttTask } from "./gantt-model.js";
import {
	ganttAxisTicks,
	ganttScale,
	timeToGanttX,
	GANTT_FRAME_ROWS,
	GANTT_DAY_W,
	GANTT_ROW_H,
	GANTT_RULER_LABEL_Y,
	GANTT_RULER_Y,
	GANTT_SECTION_GAP,
	GANTT_SECTION_REACH,
	type GanttScale,
	type GanttTick,
} from "./gantt-layout.js";

/** The rel an order relation is, or is below: OWL-Time's `intervalAfter`, of which `dcterms:requires` is one. */
const ORDER_REL = LinkRelations.INTERVAL_AFTER.rel;

/** The layouts of time a lane view draws: a timeline, a lane per record on a linear calendar; a calendar, a row per week and a column per
 *  day; and lifelines, a lane per actor on rows in the order records were made. */
export const INTERVAL_LAYOUT = { timeline: "timeline", calendar: "calendar", lifelines: "lifelines" } as const;
export type TIntervalLayout = (typeof INTERVAL_LAYOUT)[keyof typeof INTERVAL_LAYOUT];

/** A record a lane view draws: its id, @type and label, and the time it was made. */
export type TIntervalNode = { id: string; type: string; displayLabel?: string; __t?: number };
/** The visible model's nodes with the time each was made, which `times` holds, as a lane view and a structural layout read them. */
export const intervalNodesOf = (nodes: GraphModel["nodes"], times: ReadonlyMap<string, { ms: number }>): TIntervalNode[] =>
	nodes.map((n) => ({ id: n.id, type: n.type, displayLabel: n.displayLabel, __t: times.get(n.id)?.ms }));

/** An actor's label: its name prefixed by the noun of the role it holds, which `roleNoun` reads from the role rel by which records name
 *  it, else its own type. An id the graph doesn't hold reads as itself. */
export function actorLabelOf(
	id: string,
	party: { name: string; type: string; properties?: Record<string, unknown> } | undefined,
	roleNoun: (roleRel: unknown) => string | undefined,
): string {
	if (party === undefined) return id;
	const name = party.name === "" ? id : party.name;
	const role = roleNoun(party.properties?.[HYPERMEDIA_ROLE_REL_KEY]) ?? party.type;
	return role !== name ? `${role}, ${name}` : name;
}

/** An edge between two records: subject → object under a predicate. An actor edge points from a record to an actor. */
export type TIntervalEdge = { from: string; to: string; predicate: string };
/** The edge labels whose target is a record's source actor (`from`) and its destination actor (`to`), from the catalog. */
export type TActorEdges = { from: ReadonlySet<string>; to: ReadonlySet<string> };

/** What a lane view places: the records it draws and the edges between them, the tasks among them with their spans and prerequisites, the
 *  section the reader groups each record in, the actor edges, and the label of an actor. */
export type TIntervalInput = {
	nodes: ReadonlyArray<TIntervalNode>;
	edges: ReadonlyArray<TIntervalEdge>;
	tasks: ReadonlyArray<TGanttTask>;
	sectionOf: (id: string) => TLaneSection | undefined;
	actorEdges: TActorEdges;
	labelOf: (id: string) => string;
};

/** A record's place on the plane: its lane (y), the centre of its mark along time (z), its mark's length along time, which a record
 *  without a span doesn't have, and where a calendar draws its mark again, once for each time an event repeats. */
export type TIntervalPlace = { y: number; z: number; zExtent?: number; repeats?: readonly TMarkRepeat[] };
/** A task's span in time, and whether its record dates it. */
type TIntervalSpan = { start: number; end: number; dated: boolean };
/** A lane an actor heads, and the records that stand on it in the order the layout places them. */
export type TIntervalLane = { id: string; label: string; nodeIds: string[] };
/** The ruler a layout of dates draws along time above its first lane, the heading of each section of its lanes, and the label each row
 *  states beside its first lane, which a calendar states as the date its week starts on. */
export type TRuler = { baseY: number; zMin: number; zMax: number; ticks: GanttTick[]; sections: { y: number; title: string }[]; rows: { y: number; label: string }[] };

/** Where a lane view places its records, and what it draws with them. `scale` is the timeline's, `ruler` and `spans` the timeline's and the calendar's; `lanes` are the lifelines'. */
export type TIntervalModel = {
	layout: TIntervalLayout;
	places: ReadonlyMap<string, TIntervalPlace>;
	/** The records in the order the layout places them, top to bottom and then along time: the order the accessible reading states them in. */
	order: readonly string[];
	lanes: readonly TIntervalLane[];
	/** The edges the layout draws, by their link key: an order relation between two tasks, or a message between two actors' lanes. */
	edges: ReadonlySet<string>;
	spans: ReadonlyMap<string, TIntervalSpan>;
	scale?: GanttScale;
	ruler: TRuler | null;
	/** The records at each end of the span in time and those no record dates, by id: what the axis legend names. */
	first: readonly string[];
	last: readonly string[];
	undated: readonly string[];
	/** Where a calendar's records repeat more often than it draws: the time every repeat is drawn before and none from, and the records that repeat, by id. */
	repeatsUntil?: { time: number; ids: readonly string[] };
	extent: GanttExtent | null;
};

/** Returns whether the picture draws a box around each group: where the layout places nodes in groups, and where a timeline sections its
 *  lanes by the same groups, so one group mechanism draws them in every view. */
export const drawsGroups = (grouped: boolean, ruler: TRuler | null): boolean => grouped || (ruler?.sections.length ?? 0) > 0;

/** Returns whether a lane view draws an edge from its source's row to the target's lane at that row: a message between lifelines does,
 *  where an order relation between tasks runs between the sides of its marks. */
export const drawsAtRow = (layout: TIntervalLayout): boolean => layout === INTERVAL_LAYOUT.lifelines;
/** Returns whether a lane view places on a linear calendar, which a drag reschedules along and the reader's grouping sections. */
export const isTimeline = (layout: TIntervalLayout | undefined): boolean => layout === INTERVAL_LAYOUT.timeline;
/** Returns whether a lane view places records by their dates, so it reads every task of a type and a ruler dates it: a timeline and a calendar. */
export const placesByDate = (layout: TIntervalLayout | undefined): boolean => layout === INTERVAL_LAYOUT.timeline || layout === INTERVAL_LAYOUT.calendar;
/** Returns whether a lane view's lanes are its actors, so the actors' types must be shown for it to read, and an actor's name caps its lane. */
export const lanesAreActors = (layout: TIntervalLayout | undefined): boolean => layout === INTERVAL_LAYOUT.lifelines;

/** Returns where a lane view of `layout` places the records of `input`. */
export const intervalModel = (layout: TIntervalLayout, input: TIntervalInput): TIntervalModel => LAYOUT_OF[layout](input);

/** A model that places nothing. */
const emptyModel = (layout: TIntervalLayout): TIntervalModel => ({
	layout,
	places: new Map(),
	order: [],
	lanes: [],
	edges: new Set(),
	spans: new Map(),
	ruler: null,
	first: [],
	last: [],
	undated: [],
	extent: null,
});

/** The link key of an edge, as the scene keys the link it draws. */
const linkOf = ({ from, to, predicate }: TIntervalEdge): string => linkKey({ source: from, target: to, predicate });

/** A mark placed on a lane: its lane (y) and the part of the time axis (z) it spans. */
type TLaneSpan = { y: number; zFrom: number; zTo: number };

/** The extent a camera frames over lane-placed marks: the centre of their lanes and of their span in time, and the half of each, padded by
 *  `pad` so the outermost mark's label stays inside the frame. Null for a set without a mark. */
export function laneExtent(spans: Iterable<TLaneSpan>, pad: { lane: number; time: number }): GanttExtent | null {
	let [minY, maxY, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
	for (const { y, zFrom, zTo } of spans) {
		[minY, maxY, minZ, maxZ] = [Math.min(minY, y), Math.max(maxY, y), Math.min(minZ, zFrom), Math.max(maxZ, zTo)];
	}
	if (minY === Infinity) return null;
	return { cy: (minY + maxY) / 2, cz: (minZ + maxZ) / 2, halfH: Math.max((maxY - minY) / 2 + pad.lane, 1), halfW: Math.max((maxZ - minZ) / 2 + pad.time, 1) };
}

/** The extent a frame of dated bars shows: the whole span in time, and its top `GANTT_FRAME_ROWS` rows with the ruler's dates above them, a
 *  window a reader pans down where the chart holds more. */
export function barsExtentOf(bars: Iterable<TIntervalPlace>): GanttExtent | null {
	const whole = laneExtent(
		[...bars].map(({ y, z, zExtent = 0 }) => ({ y, zFrom: z - zExtent / 2, zTo: z + zExtent / 2 })),
		{ lane: GANTT_ROW_H, time: 0 },
	);
	if (whole === null) return null;
	const top = Math.max(whole.cy + whole.halfH, GANTT_RULER_LABEL_Y + GANTT_ROW_H / 2);
	const bottom = Math.max(whole.cy - whole.halfH, top - GANTT_FRAME_ROWS * GANTT_ROW_H);
	return { ...whole, cy: (top + bottom) / 2, halfH: (top - bottom) / 2, ...(bottom > whole.cy - whole.halfH ? { window: true as const } : {}) };
}

/** The places a record's mark is drawn at: its own, and each it repeats at. */
const barsAt = ({ repeats = [], ...own }: TIntervalPlace): TIntervalPlace[] => [own, ...repeats.map(({ dy, dz, zExtent }) => ({ y: own.y + dy, z: own.z + dz, zExtent }))];

/** The tasks of `input` its nodes show, by start and id, and the other records it shows, by id. */
function datedOf({ nodes, tasks }: TIntervalInput): { timed: TGanttTask[]; others: string[] } {
	const shown = new Set(nodes.map(({ id }) => id));
	const timed = tasks.filter(({ id }) => shown.has(id)).sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
	const taskIds = new Set(timed.map(({ id }) => id));
	return { timed, others: [...shown].filter((id) => !taskIds.has(id)).sort((a, b) => a.localeCompare(b)) };
}

/** What a layout of dates states of its tasks, `timed` by start: each task's span, and the tasks that start the span, end it and lack a
 *  date. A record without a date is placed from the earliest dated start, so the first day is read from the dated records that start there. */
function spanReadingOf(timed: readonly TGanttTask[]): Pick<TIntervalModel, "spans" | "first" | "last" | "undated"> {
	const start = itemAt(timed, 0).start;
	const end = Math.max(...timed.map((task) => task.end));
	const where = (holds: (task: TGanttTask) => boolean): string[] => timed.filter(holds).map(({ id }) => id);
	const datedFirst = where((task) => task.dated && task.start === start);
	return {
		spans: new Map(timed.map(({ id, start: s, end: e, dated }) => [id, { start: s, end: e, dated }])),
		first: datedFirst.length > 0 ? datedFirst : where((task) => task.start === start),
		last: where((task) => task.end === end),
		undated: where((task) => !task.dated),
	};
}

/**
 * A timeline: a lane for each record, grouped by its section in the order of each section's first start, the sections without a task after
 * those with one. Within a section the tasks come by start and id, then the other records by id at the axis start. A section's first lane
 * stands `GANTT_SECTION_GAP` below the lane before it, which holds the boxes' margins and the section's title. One scale spans every task;
 * a task's bar is centred on its span and as long as it. The edges it draws are the order relations between two of its tasks: an edge whose
 * rel is `time:intervalAfter` or below it, from a task to one of its prerequisites.
 */
function timelineOf(input: TIntervalInput): TIntervalModel {
	const { edges, sectionOf } = input;
	const { timed, others } = datedOf(input);
	if (timed.length === 0) return emptyModel(INTERVAL_LAYOUT.timeline);
	const rows = [...timed.map(({ id }) => id), ...others];
	const sectionOrder = [...new Set(rows.map((id) => sectionOf(id)?.id))];
	rows.sort((a, b) => sectionOrder.indexOf(sectionOf(a)?.id) - sectionOrder.indexOf(sectionOf(b)?.id));
	const reading = spanReadingOf(timed);
	const scale = ganttScale(itemAt(timed, 0).start, Math.max(...timed.map(({ end }) => end)));
	const zMin = timeToGanttX(scale.min, scale);
	const byId = new Map(timed.map((task) => [task.id, task]));
	const places = new Map<string, TIntervalPlace>();
	const sections: TRuler["sections"] = [];
	let y = 0;
	rows.forEach((id, i) => {
		const section = sectionOf(id);
		const heads = section !== undefined && section.id !== (i > 0 ? sectionOf(rows[i - 1] as string)?.id : undefined);
		if (heads) y -= GANTT_SECTION_GAP;
		else if (i > 0) y -= GANTT_ROW_H;
		if (heads) sections.push({ y: y + GANTT_SECTION_REACH, title: section.title });
		const task = byId.get(id);
		places.set(id, task === undefined ? { y, z: zMin } : { y, z: timeToGanttX((task.start + task.end) / 2, scale), zExtent: ((task.end - task.start) / scale.span) * scale.width });
	});
	const ordered = ({ from, to, predicate }: TIntervalEdge): boolean => isSubPropertyOf(predicate, ORDER_REL) && byId.get(from)?.prerequisites.includes(to) === true;
	return {
		...emptyModel(INTERVAL_LAYOUT.timeline),
		...reading,
		places,
		order: rows,
		edges: new Set(edges.filter(ordered).map(linkOf)),
		scale,
		ruler: { baseY: GANTT_RULER_Y, zMin, zMax: timeToGanttX(scale.min + scale.span, scale), ticks: ganttAxisTicks(scale), sections, rows: [] },
		extent: barsExtentOf(timed.map(({ id }) => valueAt(places, id, "the timeline's places"))),
	};
}

const WEEK_MS = ISO_WEEKDAYS.length * DAY_MS;
/** The weekday of the epoch's first day, 1970-01-01, a Thursday, Monday first. */
const EPOCH_WEEKDAY = ISO_WEEKDAYS.indexOf("Thu");
/** The start of the ISO 8601 week, in UTC as the timeline's ruler dates, that holds `ms`. */
const weekOf = (ms: number): number => {
	const day = Math.floor(ms / DAY_MS);
	const days = ISO_WEEKDAYS.length;
	return (day - ((((day + EPOCH_WEEKDAY) % days) + days) % days)) * DAY_MS;
};
/** The z of time `ms` in the week that starts at `week`: `GANTT_DAY_W` a day, the week centred on the origin. */
const weekZ = (ms: number, week: number): number => ((ms - week) / DAY_MS - ISO_WEEKDAYS.length / 2) * GANTT_DAY_W;

// C-DECISION: an event that repeats without an end is drawn through the last week the calendar's other records reach, and for five weeks from
// its own start at least, so a calendar of one weekly event shows it repeat. A calendar draws a year of repeats at most, and a bounded number of
// them, since each is a bar and a label. Where its records repeat more often, it draws every repeat before one time and states that time.
/** The weeks an event that repeats without an end is drawn over from its start, at least. */
export const CALENDAR_OPEN_WEEKS = 5;
/** The most weeks a calendar draws repeats over, from its first week, and the most repeats it draws. */
export const CALENDAR_MOST_WEEKS = 53;
export const CALENDAR_MOST_REPEATS = 1000;

/** A bar a calendar draws: a task's own, or one of the times it repeats. */
type TBar = { task: TGanttTask; start: number; end: number; repeat: boolean };
const byStart = (a: TBar, b: TBar): number => a.start - b.start || a.task.id.localeCompare(b.task.id);
/** The bars of `timed`, by start: each task's own and one for each time it repeats within the calendar's weeks, and where the calendar leaves
 *  repeats out, the time it draws them until. */
function calendarBars(timed: readonly TGanttTask[]): { bars: TBar[] } & Pick<TIntervalModel, "repeatsUntil"> {
	const limit = weekOf(itemAt(timed, 0).start) + CALENDAR_MOST_WEEKS * WEEK_MS;
	let repeats: TBar[] = [];
	let until = Number.POSITIVE_INFINITY;
	// Each event is read up to the time the repeats before it reach the bound at, so a read of many events stays as short as what is drawn.
	const repeat = (task: TGanttTask, before: number): void => {
		if (task.repeats === undefined) return;
		const starts = occurrencesOf(task.repeats.startDate, task.repeats.schedule, Math.min(before, limit, until), CALENDAR_MOST_REPEATS + 1);
		repeats = [...repeats, ...starts.map((start) => ({ task, start, end: start + task.end - task.start, repeat: true }))].sort(byStart);
		until = repeats[CALENDAR_MOST_REPEATS]?.start ?? until;
		repeats = repeats.filter(({ start }) => start < until);
	};
	const repeating = timed.filter((task) => task.repeats !== undefined);
	const isOpen = ({ repeats }: TGanttTask): boolean => repeats?.schedule.endDate === undefined && repeats?.schedule.repeatCount === undefined;
	for (const task of repeating) if (!isOpen(task)) repeat(task, limit);
	const reached = weekOf(Math.max(...[...timed, ...repeats].map(({ start }) => start))) + WEEK_MS;
	for (const task of repeating) if (isOpen(task)) repeat(task, Math.max(reached, weekOf(task.start) + CALENDAR_OPEN_WEEKS * WEEK_MS));
	const bars = [...timed.map((task): TBar => ({ task, start: task.start, end: task.end, repeat: false })), ...repeats].sort(byStart);
	return until === Number.POSITIVE_INFINITY ? { bars } : { bars, repeatsUntil: { time: until, ids: repeating.map(({ id }) => id) } };
}

/**
 * A calendar: a row for each week that holds a task's start or a time it repeats, in the order of its weeks, labelled by the date it starts on, and a column for
 * each day of the week, Monday first, as the ruler's ticks name them. A task stands in the row of its start's week, its bar from its start to
 * its end along its days, and again at each time it repeats (`calendarBars`); a task that ends past its week's end is drawn to the week's end, and its span states the whole. Tasks whose marks
 * overlap, a mark reaching to its bar's end or its label's, whichever is further, stand on lanes of their own within the row, each on the
 * first lane free at its start. The other records stand on a lane each after the last week, at the week's start. A calendar draws no edges,
 * and its frame holds each row's whole week and its label.
 */
function calendarOf(input: TIntervalInput): TIntervalModel {
	const { timed, others } = datedOf(input);
	if (timed.length === 0) return emptyModel(INTERVAL_LAYOUT.calendar);
	const places = new Map<string, TIntervalPlace>();
	const rows: TRuler["rows"] = [];
	const { bars, ...left } = calendarBars(timed);
	const repeats = new Map<string, TMarkRepeat[]>();
	const weeks = [...new Set(bars.map(({ start }) => weekOf(start)))];
	let y = 0;
	for (const week of weeks) {
		const laneReach: number[] = [];
		for (const { task, start, end, repeat } of bars.filter((bar) => weekOf(bar.start) === week)) {
			const [zFrom, zTo] = [weekZ(start, week), weekZ(Math.min(end, week + WEEK_MS), week)];
			const free = laneReach.findIndex((reach) => reach <= zFrom);
			const lane = free === -1 ? laneReach.length : free;
			laneReach[lane] = Math.max(zTo, zFrom + 2 * labelHalfWidth(task.label));
			const bar = { y: y - lane * GANTT_ROW_H, z: (zFrom + zTo) / 2, zExtent: zTo - zFrom };
			const own = places.get(task.id);
			if (!repeat || own === undefined) places.set(task.id, bar);
			else repeats.set(task.id, [...(repeats.get(task.id) ?? []), { dy: bar.y - own.y, dz: bar.z - own.z, zExtent: bar.zExtent }]);
		}
		rows.push({ y, label: new Date(week).toISOString().slice(0, 10) });
		y -= (laneReach.length + 1) * GANTT_ROW_H;
	}
	const [zMin, zMax] = [weekZ(0, 0), weekZ(WEEK_MS, 0)];
	// A row's label stands a day before its week, so the frame holds the label and the whole week of each row.
	const week = { z: (zMin - GANTT_DAY_W + zMax) / 2, zExtent: zMax - zMin + GANTT_DAY_W };
	others.forEach((id, i) => places.set(id, { y: y - i * GANTT_ROW_H, z: zMin }));
	for (const [id, again] of repeats) places.set(id, { ...valueAt(places, id, "the calendar's places"), repeats: again });
	const first = itemAt(weeks, 0);
	return {
		...emptyModel(INTERVAL_LAYOUT.calendar),
		...spanReadingOf(timed),
		...left,
		places,
		order: [...timed.map(({ id }) => id), ...others],
		ruler: { baseY: GANTT_RULER_Y, zMin, zMax, ticks: ISO_WEEKDAYS.map((label, day) => ({ ms: first + day * DAY_MS, z: weekZ(day * DAY_MS, 0), label })), sections: [], rows },
		extent: barsExtentOf([...[...places.values()].flatMap(barsAt), ...rows.map(({ y: rowY }) => ({ y: rowY, ...week }))]),
	};
}

/** The layout of each kind a lane view draws. */
const LAYOUT_OF: Record<TIntervalLayout, (input: TIntervalInput) => TIntervalModel> = { timeline: timelineOf, calendar: calendarOf, lifelines: lifelinesOf };

/** y spacing between lifelines, wide enough that a message between adjacent lifelines reads clearly. */
export const LIFELINE_SPACING = 70;
/** z between consecutive rows. Rows are ordinal: one row per record in the order records were made, so a burst within one second reads as
 *  its rows, and a long pause is as tall as a short one. */
export const LIFELINE_ROW_GAP = 12;
/** Clear space between one lifeline and the next, on top of the widest chip standing against each. */
const LIFELINE_GAP = 24;
/** The lane a record that names no shown actor rests on, outside the lifelines. */
const MARGIN_LANE = "";

/**
 * Lifelines: each actor an edge from a record names is a lane, left to right in the order of its first involvement, ties by id. Each other
 * record takes a row of its own in the order records were made, and stands on the lane of the actor it came from, else of the actor it is
 * directed to, else on a margin lane outside the lifelines. An actor's mark spans the rows of its own records. A record that came from one
 * actor and is directed to another is a message, drawn as an arrow from its row on the sender's lane to the recipient's lane at that row.
 */
function lifelinesOf({ nodes, edges, actorEdges, labelOf }: TIntervalInput): TIntervalModel {
	const byId = new Map(nodes.map((n) => [n.id, n] as const));
	const sources = new Map<string, Set<string>>();
	const destinations = new Map<string, Set<string>>();
	const add = (into: Map<string, Set<string>>, key: string, value: string): void => void (into.get(key) ?? into.set(key, new Set()).get(key))?.add(value);
	const actorEdgesOf = edges.filter((e) => byId.has(e.to) && byId.has(e.from) && (actorEdges.from.has(e.predicate) || actorEdges.to.has(e.predicate)));
	for (const e of actorEdgesOf) add(actorEdges.from.has(e.predicate) ? sources : destinations, e.from, e.to);
	// An actor is first involved when it is made, or when a message it sends or receives is.
	const earliest = new Map<string, number>();
	const involve = (id: string, t: number): void => void earliest.set(id, Math.min(earliest.get(id) ?? Infinity, t));
	for (const e of actorEdgesOf) involve(e.to, orderTimeOf(byId.get(e.to)?.__t));
	for (const [id, from] of sources)
		for (const sender of from)
			for (const recipient of destinations.get(id) ?? []) if (sender !== recipient) for (const party of [sender, recipient]) involve(party, orderTimeOf(byId.get(id)?.__t));
	const actorIds = [...earliest.keys()].sort((a, b) => valueAt(earliest, a, "the first involvements") - valueAt(earliest, b, "the first involvements") || a.localeCompare(b));
	const isActor = new Set(actorIds);
	// The lane of each record: the actor it came from, else the actor it addresses.
	const laneOf = new Map<string, string>();
	for (const into of [sources, destinations])
		for (const [id, actors] of into) for (const actor of actors) if (!isActor.has(id) && !laneOf.has(id) && isActor.has(actor)) laneOf.set(id, actor);
	const records = nodes.filter((n) => !isActor.has(n.id)).sort((a, b) => orderTimeOf(a.__t) - orderTimeOf(b.__t) || a.id.localeCompare(b.id));
	const rowOf = new Map(records.map((n, i) => [n.id, i * LIFELINE_ROW_GAP]));
	// Each lane stands clear of the widest chip on the lane before it, since a record's chip reads across the lane axis.
	const lanesInOrder = [MARGIN_LANE, ...actorIds];
	const widest = new Map(lanesInOrder.map((lane) => [lane, LIFELINE_SPACING / 2]));
	for (const n of records) {
		const lane = laneOf.get(n.id) ?? MARGIN_LANE;
		widest.set(lane, Math.max(valueAt(widest, lane, "the lane widths"), labelHalfWidth(labelOf(n.id))));
	}
	const laneY = new Map<string, number>();
	let cursor = 0;
	for (const lane of lanesInOrder) {
		const half = valueAt(widest, lane, "the lane widths");
		laneY.set(lane, cursor + half);
		cursor += 2 * half + LIFELINE_GAP;
	}
	const places = new Map<string, TIntervalPlace>();
	for (const n of records) places.set(n.id, { y: valueAt(laneY, laneOf.get(n.id) ?? MARGIN_LANE, "the lanes"), z: valueAt(rowOf, n.id, "the rows") });
	const lanes: TIntervalLane[] = actorIds.map((id) => ({ id, label: labelOf(id), nodeIds: records.filter((n) => laneOf.get(n.id) === id).map((n) => n.id) }));
	// An actor's mark spans the rows of its own records, and the first row where it has none.
	for (const { id, nodeIds } of lanes) {
		const rows = nodeIds.map((record) => valueAt(rowOf, record, "the rows"));
		const [z0, z1] = rows.length === 0 ? [0, 0] : [Math.min(...rows), Math.max(...rows)];
		places.set(id, { y: valueAt(laneY, id, "the lanes"), z: (z0 + z1) / 2, zExtent: z1 - z0 });
	}
	const messages = actorEdgesOf.filter(
		(e) => actorEdges.to.has(e.predicate) && isActor.has(e.to) && laneOf.has(e.from) && laneOf.get(e.from) !== e.to && (sources.get(e.from)?.size ?? 0) > 0,
	);
	return {
		...emptyModel(INTERVAL_LAYOUT.lifelines),
		places,
		order: [...actorIds, ...records.map(({ id }) => id)],
		lanes,
		edges: new Set(messages.map(linkOf)),
		extent: laneExtent(
			[...places.values()].map(({ y, z }) => ({ y, zFrom: z, zTo: z })),
			{ lane: LIFELINE_SPACING, time: GANTT_ROW_H },
		),
	};
}
