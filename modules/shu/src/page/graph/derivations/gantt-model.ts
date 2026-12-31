/**
 * Project quads into the renderer-agnostic Gantt model. A node is a task when it carries a `schema:startTime` property, or when the read of
 * task states names it; its times are recognised by their declared upper concept (isSubPropertyOf), so ANY concrete vocabulary under
 * `schema:startTime`/`schema:endTime`/`schema:duration`/`hbn:estimatedDuration` is picked up, not a fixed predicate list, and its prerequisites
 * are those the read of task states states of it, so the view derives no prerequisite of its own. A task whose record states no start, such
 * as a row of a plan document, is placed after its prerequisites for its estimated duration, or `UNDATED_TASK_MS` where it states none, as a
 * schedule without dates is drawn. A task that states when it is planned to start (`schema:scheduledTime`) is drawn from that time, and another that states a forecast
 * start and end, as a schedule places it, is drawn at them, each still undated, since neither states that its work started.
 */
import { LinkRelations, isSubPropertyOf } from "@haibun/core/lib/domains/resources.js";
import { recordTimeMs, timeAfter } from "@haibun/core/lib/actuality/domains/record-time.js";
import type { ConcernType } from "@haibun/core/lib/records/derivations/concern-type.js";
import type { RescheduleUpdate } from "../domains/scene-model.js";
import { DAY_MS } from "@haibun/core/lib/actuality/domains/record-time.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import type { TTaskState, TTaskStates } from "@haibun/core/lib/records/domains/task-state.js";
import { scheduleTasks, type TScheduleTask, type TSpan } from "@haibun/core/lib/records/derivations/task-schedule.js";
import { CalendarTimeSchema, ScheduleFieldsSchema, type TScheduleFields } from "@haibun/core/lib/domains/schedule.js";
import { workFieldsOf } from "@haibun/core/lib/records/derivations/work-fields.js";

/** A schedulable node: an id + label, a start/end on the calendar (epoch ms), whether its record dates it or it is placed after its
 *  prerequisites, the work core reads from its estimated duration (ms, none where it states none), the ids of the prerequisites the read of task states states
 *  of it, and the task states its record holds (core `task-state.ts`), empty where it holds none. Consumed by the 3D gantt layout
 *  (positions + duration widths). */
export type TGanttTask = {
	id: string;
	label: string;
	start: number;
	end: number;
	dated: boolean;
	effortMs: number;
	prerequisites: readonly string[];
	states: readonly TTaskState[];
	/** The start as its record states it and the schedule it repeats by, for a record that states one (`schema:eventSchedule`). */
	repeats?: { startDate: string; schedule: TScheduleFields };
};

/** The values the read of task states states of each subject (its states and its prerequisites), by its id. A subject it doesn't name
 *  holds none. */
export type TStatesOf = ReadonlyMap<string, TTaskStates>;

/** Whether `rel` states that its subject is work a schedule places: a schema.org actionStatus. A record that holds task states without one, as
 *  a test case does by its verdict, has no work to place. */
const statesWork = (rel: string): boolean => isSubPropertyOf(rel, LinkRelations.ACTION_STATUS.rel);
type TGanttModel = { tasks: TGanttTask[] };

const G_START = LinkRelations.START_TIME.rel;
const GENERATED = LinkRelations.GENERATED_AT_TIME.rel;
const G_PRODUCED = LinkRelations.GENERATED.rel;

/** The length of a task whose record states neither a start, an end nor an estimated duration: one day, placed after its prerequisites. */
export const UNDATED_TASK_MS = DAY_MS;
/** The length of an undated task whose record estimates `effortMs` of work, `UNDATED_TASK_MS` where it estimates none. */
const workLengthMs = (effortMs: number): number => (effortMs > 0 ? effortMs : UNDATED_TASK_MS);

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

const SCHEDULED_BY = LinkRelations.EVENT_SCHEDULE.rel;
const START_DATE = LinkRelations.START_DATE.rel;

/** Returns the schedule each of `scheduleIds` states in `read`, by its id. A record that isn't a whole schedule, such as one whose level the
 *  reader doesn't hold, states none. */
function schedulesOf(scheduleIds: ReadonlySet<unknown>, read: readonly TQuad[], relOf: RelOf): Map<unknown, TScheduleFields> {
	const fields = new Map<unknown, Record<string, unknown>>();
	if (scheduleIds.size === 0) return new Map();
	for (const q of read) if (scheduleIds.has(q.subject)) fields.set(q.subject, { ...fields.get(q.subject), [relOf(q.predicate, q.namedGraph)]: q.object });
	return new Map(
		[...fields].flatMap(([id, stated]) => {
			const { data } = ScheduleFieldsSchema.safeParse(stated);
			return data === undefined ? [] : [[id, data] as const];
		}),
	);
}

/** Build the Gantt model from quads, each task labelled by its subject and carrying the states `statesOf` holds for it. A task's bar also
 *  spans the generation times of the records it generated (`prov:generated`), such as its commits, which `read` states: every record the
 *  view read, those of a type it doesn't draw among them. A subject without a
 *  `schema:startTime` is a task where `statesOf` names it and it states a schema.org actionStatus, placed at the latest end of its prerequisites, or at the first start the tasks state,
 *  else at the first time a record of them was generated, for `UNDATED_TASK_MS`. Any other subject without a `schema:startTime` isn't a task. */
export function quadsToGanttModel(quads: TQuad[], relOf: RelOf, statesOf: TStatesOf, read: readonly TQuad[] = quads): TGanttModel {
	const generatedTimes = generationTimes(read, relOf);
	const schedules = schedulesOf(new Set(quads.flatMap((q) => (isSubPropertyOf(relOf(q.predicate, q.namedGraph), SCHEDULED_BY) ? [q.object] : []))), read, relOf);
	const bySubject = new Map<string, [TQuad, ...TQuad[]]>();
	for (const q of quads) {
		const list = bySubject.get(q.subject);
		if (list) list.push(q);
		else bySubject.set(q.subject, [q]);
	}
	const tasks: TGanttTask[] = [];
	const undated: Array<Omit<TGanttTask, "start" | "end" | "dated"> & { generated: number[]; placed?: TSpan }> = [];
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
		const { duration, effortMs, scheduled, forecast } = work;
		// U-DECISION: a planned start is what a person chose, so it places its task ahead of the forecast that a schedule computed.
		const placed = scheduled === undefined ? forecast : { start: scheduled, end: scheduled + workLengthMs(effortMs) };
		// A subject the read of task states doesn't name holds no task state and no prerequisite.
		const read = statesOf.get(subject);
		const task = { id: subject, label: subject, effortMs, prerequisites: read?.prerequisites.map(({ id }) => id) ?? [], states: read?.states ?? [] };
		// A subject can carry several start-kind times (an activity's startedAtTime plus its record's generatedAtTime);
		// min/max keeps the true interval regardless of quad order.
		const start = Math.min(...starts.filter((t) => !Number.isNaN(t)));
		if (!Number.isFinite(start)) {
			if (read !== undefined && statements.some(([rel]) => statesWork(rel))) undated.push({ ...task, generated, placed });
			continue;
		}
		const endCandidates = ends.filter((t) => !Number.isNaN(t));
		// The subject is a dated instant where it doesn't have an end-kind time or a duration (a milestone note, a generated record):
		// a zero-length task placed at its moment, so every dated record shows on the timeline, point or bar.
		const end = endCandidates.length > 0 ? Math.max(...endCandidates) : ((duration === undefined ? undefined : timeAfter(start, duration)) ?? start);
		const schedule = schedules.get(statements.find(([rel]) => isSubPropertyOf(rel, SCHEDULED_BY))?.[1]);
		const startDate = CalendarTimeSchema.safeParse(statements.find(([rel]) => isSubPropertyOf(rel, START_DATE))?.[1]);
		tasks.push({ ...task, start, end, dated: true, ...(schedule === undefined || !startDate.success ? {} : { repeats: { startDate: startDate.data, schedule } }) });
	}
	tasks.push(...placedAfterPrerequisites(undated, tasks));
	tasks.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
	return { tasks };
}

/** Places each task of `undated` at the latest end of its prerequisites among `dated` and `undated`, or at the first start of `dated`, else
 *  at the first time a record of `undated` was generated, for its estimated duration, or `UNDATED_TASK_MS` where it states none
 *  (`scheduleTasks`). A task that is planned or forecast to start at a time keeps it, and a task on a cycle of prerequisites, which the read of task states refuses,
 *  places at the origin. */
function placedAfterPrerequisites(
	undated: ReadonlyArray<Omit<TGanttTask, "start" | "end" | "dated"> & { generated: number[]; placed?: TSpan }>,
	dated: readonly TGanttTask[],
): TGanttTask[] {
	const firstOf = (times: number[]): number | undefined => (times.length === 0 ? undefined : Math.min(...times));
	const origin = firstOf(dated.map(({ start }) => start)) ?? firstOf(undated.flatMap(({ generated }) => generated.filter((t) => !Number.isNaN(t)))) ?? 0;
	const fixedOf = ({ id, start, end }: TGanttTask): TScheduleTask => ({ id, requires: [], durationMs: end - start, fixed: { start, end } });
	const scheduled = scheduleTasks(
		[
			...dated.map(fixedOf),
			...undated.map((task) => ({
				id: task.id,
				requires: task.prerequisites,
				durationMs: workLengthMs(task.effortMs),
				...(task.placed === undefined ? {} : { fixed: task.placed }),
			})),
		],
		origin,
	);
	const spans = new Map(scheduled.placements.map(({ id, start, end }) => [id, { start, end }]));
	return undated.map(({ generated: _, placed: __, ...task }) => ({
		...task,
		...(spans.get(task.id) ?? { start: origin, end: origin + workLengthMs(task.effortMs) }),
		dated: false,
	}));
}

/** True when any subject carries a `schema:startTime`-kind property, or is a task `statesOf` names: the cue a paint-picker uses to offer the Gantt view. */
export function isGanttable(quads: TQuad[], relOf: RelOf, statesOf: TStatesOf): boolean {
	return quads.some(({ subject, predicate, namedGraph }) => {
		const rel = relOf(predicate, namedGraph);
		return (statesWork(rel) && statesOf.has(subject)) || isSubPropertyOf(rel, G_START);
	});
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

/** The fields a reschedule of a task writes: the one that states when it is planned to start, or those that state when it starts and ends. */
export type TTaskTimeFields = { plannedField: string } | { plannedField?: undefined; startField: string; endField?: string };

/** Returns the field of `type` that states when a task is planned to start, or else its fields beneath `schema:startTime` and `schema:endTime`. A type that declares no start takes PROV's start, and one the
 *  catalog doesn't declare takes PROV's start and end. */
export function taskTimeFields(type: ConcernType | undefined): TTaskTimeFields {
	const plannedField = type?.fieldBeneath(LinkRelations.SCHEDULED_TIME.rel);
	if (plannedField !== undefined) return { plannedField };
	const startField = type?.fieldBeneath(LinkRelations.START_TIME.rel) ?? LinkRelations.STARTED_AT_TIME.rel;
	const endField = type === undefined ? LinkRelations.ENDED_AT_TIME.rel : type.fieldBeneath(LinkRelations.END_TIME.rel);
	return { startField, ...(endField === undefined ? {} : { endField }) };
}

/** Returns the writes that move task `draggedId` by `deltaMs` and every task that depends on it by the same difference (`cascadeReschedule`). `typeOf` names the type
 *  of a task the scene holds, and `fieldsOf` the fields of a type that a reschedule writes. Where the dragged task's type states a planned start, that field of the
 *  dragged task is the one write: when the work started and what a schedule forecasts stay as they are, and so do the tasks that depend on it. A task the scene doesn't hold takes the dragged task's type. */
export function rescheduleWrites(
	draggedId: string,
	draggedType: string,
	deltaMs: number,
	tasks: TGanttTask[],
	typeOf: (id: string) => string | undefined,
	fieldsOf: (type: string) => TTaskTimeFields,
): RescheduleUpdate[] {
	const labelOf = (id: string): string => typeOf(id) ?? draggedType;
	const planned = fieldsOf(labelOf(draggedId)).plannedField !== undefined;
	return [...cascadeReschedule(draggedId, deltaMs, tasks)].flatMap(([id, { start, end }]) => {
		if (planned && id !== draggedId) return [];
		const label = labelOf(id);
		const fields = fieldsOf(label);
		if (fields.plannedField !== undefined) return [{ label, id, data: { [fields.plannedField]: new Date(start).toISOString() } }];
		const { startField, endField } = fields;
		return { label, id, data: { [startField]: new Date(start).toISOString(), ...(endField === undefined ? {} : { [endField]: new Date(end).toISOString() }) } };
	});
}

/** The cluster whose sample omits records while its sampled records include one of `tasks`, so the tasks it leaves out aren't placed;
 *  undefined where every type of a task is read whole. */
export const clusterOmittingTasks = (clusters: readonly TCluster[], tasks: readonly TGanttTask[]): TCluster | undefined => {
	const ids = new Set(tasks.map(({ id }) => id));
	return clusters.find(({ omittedCount, sampledSubjects }) => omittedCount > 0 && sampledSubjects.some((subject) => ids.has(subject)));
};
