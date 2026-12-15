/**
 * Places tasks in time after their prerequisites, on workers where the caller states them: one scheduler for a view that draws undated
 * tasks and a plan that forecasts its rows. A task starts no earlier than `from`, the end of each prerequisite the tasks hold, and the time
 * its worker is free; a task the caller fixes keeps its span and takes no worker. The tasks are placed in the order that places each
 * task's prerequisites before it (`stronglyConnected`), which keeps the caller's order among tasks that don't wait on one another, and a
 * task on a cycle of prerequisites isn't placed.
 */
import { stronglyConnected } from "./strongly-connected.js";

/** A time span, from its start to its end (epoch ms). */
export type TSpan = { start: number; end: number };

/** A task to place: the tasks it waits for, how long it lasts, and the span the caller fixes, where it does. */
export type TScheduleTask = { id: string; requires: readonly string[]; durationMs: number; fixed?: TSpan };

/** A worker the schedule places tasks on, and when it is free (epoch ms). */
export type TScheduleWorker = { id: string; freeAt: number };

/** A task placed in time, on the worker it is placed on where the schedule has workers. */
export type TTaskPlacement = TSpan & { id: string; worker?: string };

/** A task the schedule doesn't place, and why. */
export type TTaskUnplaced = { id: string; reason: string };

/** Returns the placements of `tasks` from `from`, on `workers` where it is stated and else each as soon as its prerequisites end, in the
 *  order that places each task's prerequisites before it, and the tasks it doesn't place: those on a cycle, and those no worker takes. */
export function scheduleTasks(tasks: readonly TScheduleTask[], from: number, workers?: readonly TScheduleWorker[]): { placements: TTaskPlacement[]; unplaced: TTaskUnplaced[] } {
	const byId = new Map(tasks.map((task) => [task.id, task]));
	const requiresOf = (id: string): readonly string[] => byId.get(id)?.requires ?? [];
	const free = new Map((workers ?? []).map(({ id, freeAt }) => [id, Math.max(freeAt, from)]));
	const ends = new Map<string, number>();
	const placements: TTaskPlacement[] = [];
	const unplaced: TTaskUnplaced[] = [];
	for (const component of stronglyConnected([...byId.keys()], requiresOf)) {
		const [only] = component;
		if (component.length > 1 || (only !== undefined && requiresOf(only).includes(only))) {
			for (const id of component) unplaced.push({ id, reason: `the task ${id} is on a cycle of prerequisites through ${component.join(", ")}` });
			continue;
		}
		const task = only === undefined ? undefined : byId.get(only);
		if (task === undefined) continue;
		if (task.fixed !== undefined) {
			placements.push({ id: task.id, ...task.fixed });
			ends.set(task.id, task.fixed.end);
			continue;
		}
		const readyAt = Math.max(from, ...task.requires.map((id) => ends.get(id) ?? from));
		const chosen = workers === undefined ? undefined : ([...free.entries()].find(([, at]) => at <= readyAt) ?? [...free.entries()].sort(([, a], [, b]) => a - b)[0]);
		if (workers !== undefined && chosen === undefined) {
			unplaced.push({ id: task.id, reason: `no worker is free to take the task ${task.id}` });
			continue;
		}
		const start = Math.max(chosen?.[1] ?? readyAt, readyAt);
		const end = start + task.durationMs;
		placements.push({ id: task.id, start, end, ...(chosen === undefined ? {} : { worker: chosen[0] }) });
		if (chosen !== undefined) free.set(chosen[0], end);
		ends.set(task.id, end);
	}
	return { placements, unplaced };
}
