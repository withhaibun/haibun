/**
 * Project quads into the renderer-agnostic Gantt model. A node is a task when it carries a `ganttStart` property, or when the read of
 * task states names it; its fields are recognised by their declared upper concept (isSubPropertyOf), so ANY concrete vocabulary under
 * `ganttStart`/`ganttEnd`/`ganttDuration`/`ganttEffort`/`ganttDepends` is picked up, not a fixed predicate list. A task whose record
 * states no start, such as a row of a plan document, is placed after its prerequisites for `UNDATED_TASK_MS`, as a schedule without dates
 * is drawn.
 */
import { LinkRelations, isSubPropertyOf } from "@haibun/core/lib/domains/resources.js";
import type { RescheduleUpdate } from "../domains/scene-model.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import type { TTaskState } from "@haibun/core/lib/records/domains/task-state.js";

/** A schedulable node: an id + label, a start/end on the calendar (epoch ms), optional effort (work, in the same unit
 *  as the elapsed span), the ids of the tasks that precede it, and the task states its record holds (core `task-state.ts`), empty where
 *  it holds none. Consumed by the 3D gantt layout (positions + duration widths). */
export type TGanttTask = { id: string; label: string; start: number; end: number; effort?: number; dependsOn?: string[]; section?: string; states: readonly TTaskState[] };

/** The task states of each subject, by its id, as the read of task states returns them. A subject it doesn't name holds none. */
export type TStatesOf = ReadonlyMap<string, readonly TTaskState[]>;
type TGanttModel = { tasks: TGanttTask[] };

const G_START = LinkRelations.GANTT_START.rel;
const G_END = LinkRelations.GANTT_END.rel;
const G_DURATION = LinkRelations.GANTT_DURATION.rel;
const G_EFFORT = LinkRelations.GANTT_EFFORT.rel;
const G_DEPENDS = LinkRelations.GANTT_DEPENDS.rel;
const GENERATED = LinkRelations.GENERATED_AT_TIME.rel;
const PART_OF = LinkRelations.PART_OF.rel;

/** The length of a task whose record states neither a start nor an end: one day, placed after its prerequisites. */
export const UNDATED_TASK_MS = 86_400_000;

/** Map a quad's (predicate, graph) to its link relation. A consumer passes a resolver (the page's catalog, which keys off
 *  the graph type) for its own predicates. */
export type RelOf = (predicate: string, graph: string) => string;

/** The relation of a quad whose predicate is a canonical rel: the predicate itself. */
export const canonicalRel: RelOf = (predicate) => predicate;

const parseTime = (v: unknown): number => {
	const ms = Date.parse(String(v));
	return Number.isNaN(ms) ? Number(v) : ms;
};
const parseNum = (v: unknown): number | undefined => {
	const n = Number(v);
	return Number.isFinite(n) ? n : undefined;
};

/** Build the Gantt model from quads, each task labelled by its subject and carrying the states `statesOf` holds for it. A subject without a
 *  `ganttStart` is a task where `statesOf` names it, placed at the latest end of its prerequisites, or at the first start the tasks state,
 *  else at the first time a record of them was generated, for `UNDATED_TASK_MS`. Any other subject without a `ganttStart` isn't a task. */
export function quadsToGanttModel(quads: TQuad[], relOf: RelOf, statesOf: TStatesOf): TGanttModel {
	const bySubject = new Map<string, [TQuad, ...TQuad[]]>();
	for (const q of quads) {
		const list = bySubject.get(q.subject);
		if (list) list.push(q);
		else bySubject.set(q.subject, [q]);
	}
	const tasks: TGanttTask[] = [];
	const undated: Array<Omit<TGanttTask, "start" | "end"> & { generated: number[] }> = [];
	for (const [subject, sq] of bySubject) {
		const starts: number[] = [];
		const ends: number[] = [];
		const generated: number[] = [];
		let duration: number | undefined;
		let effort: number | undefined;
		const dependsOn: string[] = [];
		let section: string | undefined;
		for (const q of sq) {
			const rel = relOf(q.predicate, q.namedGraph);
			if (isSubPropertyOf(rel, G_START)) starts.push(parseTime(q.object));
			else if (isSubPropertyOf(rel, G_END)) ends.push(parseTime(q.object));
			else if (isSubPropertyOf(rel, G_DURATION)) duration = parseNum(q.object);
			else if (isSubPropertyOf(rel, G_EFFORT)) effort = parseNum(q.object);
			else if (isSubPropertyOf(rel, G_DEPENDS) && typeof q.object === "string") dependsOn.push(q.object);
			else if (rel === GENERATED) generated.push(parseTime(q.object));
			else if (isSubPropertyOf(rel, PART_OF) && typeof q.object === "string") section = q.object;
		}
		// A subject the read of task states doesn't name holds no task state.
		const states = statesOf.get(subject) ?? [];
		const task = { id: subject, label: subject, effort, dependsOn: dependsOn.length > 0 ? dependsOn : undefined, ...(section === undefined ? {} : { section }), states };
		// A subject can carry several start-kind times (an activity's startedAtTime plus its record's generatedAtTime);
		// min/max keeps the true interval regardless of quad order.
		const start = Math.min(...starts.filter((t) => !Number.isNaN(t)));
		if (!Number.isFinite(start)) {
			if (statesOf.has(subject)) undated.push({ ...task, generated });
			continue;
		}
		const endCandidates = ends.filter((t) => !Number.isNaN(t));
		// The subject is a dated instant where it doesn't have an end-kind time or a duration (a milestone note, a generated record):
		// a zero-length task placed at its moment, so every dated record shows in the calendar, point or bar.
		const end = endCandidates.length > 0 ? Math.max(...endCandidates) : duration !== undefined ? start + duration : start;
		tasks.push({ ...task, start, end });
	}
	tasks.push(...placedAfterPrerequisites(undated, tasks));
	tasks.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
	return { tasks };
}

/** Places each task of `undated` at the latest end of its prerequisites among `dated` and `undated`, or at the first start of `dated`, else
 *  at the first time a record of `undated` was generated, for `UNDATED_TASK_MS`. A prerequisite of a cycle, which the read of task states
 *  refuses, places at the origin. */
function placedAfterPrerequisites(undated: ReadonlyArray<Omit<TGanttTask, "start" | "end"> & { generated: number[] }>, dated: readonly TGanttTask[]): TGanttTask[] {
	const firstOf = (times: number[]): number | undefined => (times.length === 0 ? undefined : Math.min(...times));
	const origin = firstOf(dated.map(({ start }) => start)) ?? firstOf(undated.flatMap(({ generated }) => generated.filter((t) => !Number.isNaN(t)))) ?? 0;
	const ends = new Map(dated.map(({ id, end }) => [id, end]));
	const byId = new Map(undated.map((task) => [task.id, task]));
	const placing = new Set<string>();
	const endOf = (id: string): number | undefined => {
		const held = ends.get(id);
		const task = byId.get(id);
		if (held !== undefined || task === undefined || placing.has(id)) return held;
		placing.add(id);
		const start = Math.max(origin, ...(task.dependsOn ?? []).flatMap((prerequisite) => [endOf(prerequisite)].flatMap((end) => (end === undefined ? [] : [end]))));
		ends.set(id, start + UNDATED_TASK_MS);
		return start + UNDATED_TASK_MS;
	};
	return undated.map(({ generated: _, ...task }) => {
		const end = endOf(task.id) ?? origin + UNDATED_TASK_MS;
		return { ...task, start: end - UNDATED_TASK_MS, end };
	});
}

/** True when any subject carries a `ganttStart`-kind property, or holds task states: the cue a paint-picker uses to offer the Gantt view. */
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
