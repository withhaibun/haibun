/**
 * Project quads into the renderer-agnostic Gantt model. A node is a task when it carries a `schema:startTime` property, or when the read of
 * task states names it; its times are recognised by their declared upper concept (isSubPropertyOf), so ANY concrete vocabulary under
 * `schema:startTime`/`schema:endTime`/`schema:duration`/`hbn:estimatedDuration` is picked up, not a fixed predicate list, and its prerequisites
 * are those the read of task states states of it, so the view derives no prerequisite of its own. A task whose record states no start, such
 * as a row of a plan document, is placed after its prerequisites for its estimated duration, or `UNDATED_TASK_MS` where it states none, as a
 * schedule without dates is drawn. A task that states a forecast start and end, as a schedule places it, is drawn at them, still undated.
 */
import { LinkRelations, isSubPropertyOf } from "@haibun/core/lib/domains/resources.js";
import { recordTimeMs, timeAfter } from "@haibun/core/lib/actuality/domains/record-time.js";
import type { RescheduleUpdate } from "../domains/scene-model.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import type { TTaskState, TTaskStates } from "@haibun/core/lib/records/domains/task-state.js";
import { scheduleTasks, type TScheduleTask, type TSpan } from "@haibun/core/lib/records/derivations/task-schedule.js";
import { workFieldsOf } from "@haibun/core/lib/records/derivations/work-fields.js";

/** A schedulable node: an id + label, a start/end on the calendar (epoch ms), whether its record dates it or it is placed after its
 *  prerequisites, the ISO 8601 duration it is estimated to take to complete, the ids of the prerequisites the read of task states states
 *  of it, and the task states its record holds (core `task-state.ts`), empty where it holds none. Consumed by the 3D gantt layout
 *  (positions + duration widths). */
export type TGanttTask = {
	id: string;
	label: string;
	start: number;
	end: number;
	dated: boolean;
	estimatedDuration?: string;
	prerequisites: readonly string[];
	states: readonly TTaskState[];
};

/** The values the read of task states states of each subject (its states and its prerequisites), by its id. A subject it doesn't name
 *  holds none. */
export type TStatesOf = ReadonlyMap<string, TTaskStates>;
type TGanttModel = { tasks: TGanttTask[] };

const G_START = LinkRelations.START_TIME.rel;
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
	const undated: Array<Omit<TGanttTask, "start" | "end" | "dated"> & { generated: number[]; forecast?: TSpan }> = [];
	for (const [subject, sq] of bySubject) {
		const statements = sq.map((q) => [relOf(q.predicate, q.namedGraph), q.object] as const);
		const work = workFieldsOf(statements);
		const starts = [...work.starts];
		const ends = [...work.ends];
		const generated: number[] = [];
		for (const [rel, object] of statements) {
			if (rel === GENERATED) generated.push(recordTimeMs(object));
			else if (rel === G_PRODUCED && typeof object === "string") {
				const produced = generatedTimes.get(object) ?? [];
				starts.push(...produced);
				ends.push(...produced);
			}
		}
		const { duration, estimatedDuration, forecast } = work;
		// A subject the read of task states doesn't name holds no task state and no prerequisite.
		const read = statesOf.get(subject);
		const task = { id: subject, label: subject, estimatedDuration, prerequisites: read?.prerequisites.map(({ id }) => id) ?? [], states: read?.states ?? [] };
		// A subject can carry several start-kind times (an activity's startedAtTime plus its record's generatedAtTime);
		// min/max keeps the true interval regardless of quad order.
		const start = Math.min(...starts.filter((t) => !Number.isNaN(t)));
		if (!Number.isFinite(start)) {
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
 *  at the first time a record of `undated` was generated, for its estimated duration, or `UNDATED_TASK_MS` where it states none
 *  (`scheduleTasks`). A task with a forecast keeps it, and a task on a cycle of prerequisites, which the read of task states refuses,
 *  places at the origin. */
function placedAfterPrerequisites(
	undated: ReadonlyArray<Omit<TGanttTask, "start" | "end" | "dated"> & { generated: number[]; forecast?: TSpan }>,
	dated: readonly TGanttTask[],
): TGanttTask[] {
	const firstOf = (times: number[]): number | undefined => (times.length === 0 ? undefined : Math.min(...times));
	const origin = firstOf(dated.map(({ start }) => start)) ?? firstOf(undated.flatMap(({ generated }) => generated.filter((t) => !Number.isNaN(t)))) ?? 0;
	const durationOf = ({ estimatedDuration }: { estimatedDuration?: string }): number => {
		const end = estimatedDuration === undefined ? undefined : timeAfter(origin, estimatedDuration);
		return end === undefined ? UNDATED_TASK_MS : end - origin;
	};
	const fixedOf = ({ id, start, end }: TGanttTask): TScheduleTask => ({ id, requires: [], durationMs: end - start, fixed: { start, end } });
	const scheduled = scheduleTasks(
		[
			...dated.map(fixedOf),
			...undated.map((task) => ({ id: task.id, requires: task.prerequisites, durationMs: durationOf(task), ...(task.forecast === undefined ? {} : { fixed: task.forecast }) })),
		],
		origin,
	);
	const spans = new Map(scheduled.placements.map(({ id, start, end }) => [id, { start, end }]));
	return undated.map(({ generated: _, forecast: __, ...task }) => ({ ...task, ...(spans.get(task.id) ?? { start: origin, end: origin + durationOf(task) }), dated: false }));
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
	const dependents = new Map<string, string[]>(); // id → the tasks whose stated prerequisites name it
	for (const t of tasks) {
		for (const prerequisite of t.prerequisites) {
			const list = dependents.get(prerequisite);
			if (list) list.push(t.id);
			else dependents.set(prerequisite, [t.id]);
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
