/**
 * Project quads into the renderer-agnostic Gantt model. A node is a task when it carries a `schema:startTime` property, or when the read of
 * task states names it; its fields are recognised by their declared upper concept (isSubPropertyOf), so ANY concrete vocabulary under
 * `schema:startTime`/`schema:endTime`/`schema:duration`/`hbn:estimatedDuration`/`time:intervalAfter` is picked up, not a fixed predicate list. A task whose record
 * states no start, such as a row of a plan document, is placed after its prerequisites for its estimated duration, or `UNDATED_TASK_MS` where
 * it states none, as a schedule without dates is drawn. A task that states a forecast start and end, as a schedule places it, is drawn at them, still undated.
 */
import { LinkRelations, isSubPropertyOf } from "@haibun/core/lib/domains/resources.js";
import { recordTimeMs, timeAfter } from "@haibun/core/lib/actuality/domains/record-time.js";
import type { RescheduleUpdate } from "../domains/scene-model.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import type { TTaskState } from "@haibun/core/lib/records/domains/task-state.js";

/** A schedulable node: an id + label, a start/end on the calendar (epoch ms), whether its record dates it or it is placed after its
 *  prerequisites, the ISO 8601 duration it is estimated to take to complete, the ids of the tasks that precede it, and the task states its
 *  record holds (core `task-state.ts`), empty where it holds none. Consumed by the 3D gantt layout (positions + duration widths). */
export type TGanttTask = { id: string; label: string; start: number; end: number; dated: boolean; estimatedDuration?: string; dependsOn?: string[]; states: readonly TTaskState[] };

/** The task states of each subject, by its id, as the read of task states returns them. A subject it doesn't name holds none. */
export type TStatesOf = ReadonlyMap<string, readonly TTaskState[]>;
type TGanttModel = { tasks: TGanttTask[] };

const G_START = LinkRelations.START_TIME.rel;
const G_END = LinkRelations.END_TIME.rel;
const G_DURATION = LinkRelations.DURATION.rel;
const G_ESTIMATED = LinkRelations.ESTIMATED_DURATION.rel;
const G_FORECAST_START = LinkRelations.FORECAST_START.rel;
const G_FORECAST_END = LinkRelations.FORECAST_END.rel;
const G_DEPENDS = LinkRelations.INTERVAL_AFTER.rel;
const GENERATED = LinkRelations.GENERATED_AT_TIME.rel;
const G_PRODUCED = LinkRelations.GENERATED.rel;

/** The length of a task whose record states neither a start, an end nor an estimated duration: one day, placed after its prerequisites. */
export const UNDATED_TASK_MS = 86_400_000;

/** Map a quad's (predicate, graph) to its link relation. A consumer passes a resolver (the page's catalog, which keys off
 *  the graph type) for its own predicates. */
export type RelOf = (predicate: string, graph: string) => string;

/** The relation of a quad whose predicate is a canonical rel: the predicate itself. */
export const canonicalRel: RelOf = (predicate) => predicate;

/** Returns the generation times `read` states of each record, by its id. */
function generationTimes(read: readonly TQuad[], relOf: RelOf): Map<string, number[]> {
	const times = new Map<string, number[]>();
	for (const q of read) {
		if (relOf(q.predicate, q.namedGraph) !== GENERATED) continue;
		const at = recordTimeMs(q.object);
		if (!Number.isNaN(at)) times.set(q.subject, [...(times.get(q.subject) ?? []), at]);
	}
	return times;
}

/** Build the Gantt model from quads, each task labelled by its subject and carrying the states `statesOf` holds for it. A task's bar also
 *  spans the generation times of the records it generated (`prov:generated`), such as its commits, which `read` states: every record the
 *  view read, those of a type it doesn't draw among them. A subject without a
 *  `schema:startTime` is a task where `statesOf` names it, placed at the latest end of its prerequisites, or at the first start the tasks state,
 *  else at the first time a record of them was generated, for `UNDATED_TASK_MS`. Any other subject without a `schema:startTime` isn't a task. */
export function quadsToGanttModel(quads: TQuad[], relOf: RelOf, statesOf: TStatesOf, read: readonly TQuad[] = quads): TGanttModel {
	const generatedTimes = generationTimes(read, relOf);
	const bySubject = new Map<string, [TQuad, ...TQuad[]]>();
	for (const q of quads) {
		const list = bySubject.get(q.subject);
		if (list) list.push(q);
		else bySubject.set(q.subject, [q]);
	}
	const tasks: TGanttTask[] = [];
	const undated: Array<Omit<TGanttTask, "start" | "end" | "dated"> & { generated: number[]; forecast?: { start: number; end: number } }> = [];
	for (const [subject, sq] of bySubject) {
		const starts: number[] = [];
		const ends: number[] = [];
		const generated: number[] = [];
		let duration: string | undefined;
		let estimatedDuration: string | undefined;
		let forecastStart: number | undefined;
		let forecastEnd: number | undefined;
		const dependsOn: string[] = [];
		for (const q of sq) {
			const rel = relOf(q.predicate, q.namedGraph);
			if (isSubPropertyOf(rel, G_START)) starts.push(recordTimeMs(q.object));
			else if (isSubPropertyOf(rel, G_END)) ends.push(recordTimeMs(q.object));
			else if (isSubPropertyOf(rel, G_DURATION)) duration = String(q.object);
			else if (isSubPropertyOf(rel, G_ESTIMATED)) estimatedDuration = String(q.object);
			else if (rel === G_FORECAST_START) forecastStart = recordTimeMs(q.object);
			else if (rel === G_FORECAST_END) forecastEnd = recordTimeMs(q.object);
			else if (isSubPropertyOf(rel, G_DEPENDS) && typeof q.object === "string") dependsOn.push(q.object);
			else if (rel === GENERATED) generated.push(recordTimeMs(q.object));
			else if (rel === G_PRODUCED && typeof q.object === "string") {
				const produced = generatedTimes.get(q.object) ?? [];
				starts.push(...produced);
				ends.push(...produced);
			}
		}
		// A subject the read of task states doesn't name holds no task state.
		const states = statesOf.get(subject) ?? [];
		const task = { id: subject, label: subject, estimatedDuration, dependsOn: dependsOn.length > 0 ? dependsOn : undefined, states };
		// A subject can carry several start-kind times (an activity's startedAtTime plus its record's generatedAtTime);
		// min/max keeps the true interval regardless of quad order.
		const start = Math.min(...starts.filter((t) => !Number.isNaN(t)));
		if (!Number.isFinite(start)) {
			const forecast =
				forecastStart === undefined || forecastEnd === undefined || Number.isNaN(forecastStart) || Number.isNaN(forecastEnd)
					? undefined
					: { start: forecastStart, end: forecastEnd };
			if (statesOf.has(subject)) undated.push({ ...task, generated, forecast });
			continue;
		}
		const endCandidates = ends.filter((t) => !Number.isNaN(t));
		// The subject is a dated instant where it doesn't have an end-kind time or a duration (a milestone note, a generated record):
		// a zero-length task placed at its moment, so every dated record shows in the calendar, point or bar.
		const end = endCandidates.length > 0 ? Math.max(...endCandidates) : ((duration === undefined ? undefined : timeAfter(start, duration)) ?? start);
		tasks.push({ ...task, start, end, dated: true });
	}
	tasks.push(...placedAfterPrerequisites(undated, tasks));
	tasks.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
	return { tasks };
}

/** Places each task of `undated` at the latest end of its prerequisites among `dated` and `undated`, or at the first start of `dated`, else
 *  at the first time a record of `undated` was generated, for its estimated duration, or `UNDATED_TASK_MS` where it states none. A
 *  prerequisite of a cycle, which the read of task states refuses, places at the origin. */
function placedAfterPrerequisites(
	undated: ReadonlyArray<Omit<TGanttTask, "start" | "end" | "dated"> & { generated: number[]; forecast?: { start: number; end: number } }>,
	dated: readonly TGanttTask[],
): TGanttTask[] {
	const firstOf = (times: number[]): number | undefined => (times.length === 0 ? undefined : Math.min(...times));
	const origin = firstOf(dated.map(({ start }) => start)) ?? firstOf(undated.flatMap(({ generated }) => generated.filter((t) => !Number.isNaN(t)))) ?? 0;
	const spans = new Map(dated.map(({ id, start, end }) => [id, { start, end }]));
	const byId = new Map(undated.map((task) => [task.id, task]));
	const placing = new Set<string>();
	const endAfter = (task: { estimatedDuration?: string }, start: number): number =>
		(task.estimatedDuration === undefined ? undefined : timeAfter(start, task.estimatedDuration)) ?? start + UNDATED_TASK_MS;
	const spanOf = (id: string): { start: number; end: number } | undefined => {
		const held = spans.get(id);
		const task = byId.get(id);
		if (held !== undefined || task === undefined || placing.has(id)) return held;
		placing.add(id);
		if (task.forecast !== undefined) {
			spans.set(id, task.forecast);
			return task.forecast;
		}
		const start = Math.max(origin, ...(task.dependsOn ?? []).flatMap((prerequisite) => [spanOf(prerequisite)?.end].flatMap((end) => (end === undefined ? [] : [end]))));
		const span = { start, end: endAfter(task, start) };
		spans.set(id, span);
		return span;
	};
	return undated.map(({ generated: _, forecast: __, ...task }) => ({ ...task, ...(spanOf(task.id) ?? { start: origin, end: endAfter(task, origin) }), dated: false }));
}

/** True when any subject carries a `schema:startTime`-kind property, or holds task states: the cue a paint-picker uses to offer the Gantt view. */
export function isGanttable(quads: TQuad[], relOf: RelOf, statesOf: TStatesOf): boolean {
	return quads.some((q) => statesOf.has(q.subject) || isSubPropertyOf(relOf(q.predicate, q.namedGraph), G_START));
}

/** Rigid dependency shift for a dragged task: moving `draggedId` by `deltaMs` moves it and every task that transitively
 *  depends on it by the same delta: a dependent can't precede the task it waits on, so the whole downstream chain slides
 *  with it. Returns each affected task's new {start, end}; tasks not downstream of the drag are absent (unchanged). */
export function cascadeReschedule(draggedId: string, deltaMs: number, tasks: TGanttTask[]): Map<string, { start: number; end: number }> {
	const byId = new Map(tasks.map((t) => [t.id, t]));
	const dependents = new Map<string, string[]>(); // id → tasks that declare dependsOn it
	for (const t of tasks) {
		if (t.dependsOn !== undefined)
			for (const dep of t.dependsOn) {
				const list = dependents.get(dep);
				if (list) list.push(t.id);
				else dependents.set(dep, [t.id]);
			}
	}
	const shifted = new Map<string, { start: number; end: number }>();
	const queue = [draggedId];
	while (queue.length > 0) {
		const id = queue.shift() as string;
		if (shifted.has(id)) continue;
		const t = byId.get(id);
		if (!t) continue;
		shifted.set(id, { start: t.start + deltaMs, end: t.end + deltaMs });
		const waiting = dependents.get(id);
		if (waiting !== undefined) queue.push(...waiting);
	}
	return shifted;
}

/** Returns the writes that move task `draggedId` by `deltaMs` and every task that depends on it by the same difference (`cascadeReschedule`). `typeOf` names the type
 *  of a task the scene holds, and `fieldsOf` the fields of a type that state its start and end. A task the scene doesn't hold takes the dragged task's type. */
export function rescheduleWrites(
	draggedId: string,
	draggedType: string,
	deltaMs: number,
	tasks: TGanttTask[],
	typeOf: (id: string) => string | undefined,
	fieldsOf: (type: string) => { startField: string; endField?: string },
): RescheduleUpdate[] {
	return [...cascadeReschedule(draggedId, deltaMs, tasks)].map(([id, { start, end }]) => {
		const found = typeOf(id);
		const label = found === undefined ? draggedType : found;
		const { startField, endField } = fieldsOf(label);
		return { label, id, data: { [startField]: new Date(start).toISOString(), ...(endField === undefined ? {} : { [endField]: new Date(end).toISOString() }) } };
	});
}

/** The cluster whose sample omits records while its sampled records include one of `tasks`, so the tasks it leaves out aren't placed;
 *  undefined where every type of a task is read whole. */
export const clusterOmittingTasks = (clusters: readonly TCluster[], tasks: readonly TGanttTask[]): TCluster | undefined => {
	const ids = new Set(tasks.map(({ id }) => id));
	return clusters.find(({ omittedCount, sampledSubjects }) => omittedCount > 0 && sampledSubjects.some((subject) => ids.has(subject)));
};
