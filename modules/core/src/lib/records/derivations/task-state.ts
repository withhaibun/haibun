/**
 * The states of each task of a bounded read (`records/domains/task-state.ts`), derived from the predicates the read states. A task's
 * prerequisites are the objects of its edges whose rel is `ganttDepends` or a subproperty of it, such as `dcterms:requires` and
 * `dependsOn`; a record replaces a task through `dcterms:replaces` or a subproperty; and a task conforms to a waypoint through
 * `dcterms:conformsTo` or a subproperty. Each rel is read through `isSubPropertyOf`, so a relation a vocabulary declares under one of
 * them is read without a change here.
 */
import { LinkRelations, isSubPropertyOf } from "../../domains/link-relations.js";
import { individualRemedy, type TIndividualAddress } from "../../domains/typed-links.js";
import { VERDICT } from "../../domains/protocol.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { itemAt, valueAt } from "../../domains/item-at.js";
import { QUEUED_STATUS } from "../domains/queue.js";
import { curieOf } from "../domains/unit.js";
import { TASK_STATE, type TTaskRead, type TTaskRecord, type TTaskState, type TTaskStatesResult } from "../domains/task-state.js";
import { stronglyConnected } from "./strongly-connected.js";

const DEPENDS = LinkRelations.GANTT_DEPENDS.rel;
const REPLACES = LinkRelations.REPLACES.rel;
const CONFORMS_TO = LinkRelations.CONFORMS_TO.rel;

/** The statuses that end a task. */
const ENDED: ReadonlySet<string> = new Set([QUEUED_STATUS.completed, QUEUED_STATUS.failed]);

const keyOf = ({ persistedAs, id }: TIndividualAddress): string => curieOf({ label: persistedAs, id });
const addressOf = ({ persistedAs, id }: TIndividualAddress): TIndividualAddress => ({ persistedAs, id });
const isOpen = (task: TTaskRecord): boolean => !ENDED.has(task.actionStatus);

/** Appends `value` to the list `key` holds in `lists`. */
const append = (lists: Map<string, string[]>, key: string, value: string): void => {
	const list = lists.get(key);
	if (list === undefined) lists.set(key, [value]);
	else list.push(value);
};

// X-DECISION: a task whose prerequisite the store doesn't hold as a record is blocked, and the state result lists that prerequisite with
// the task, so a view shows the remedy that creates or opens it, and the planner (the `untested` outcome of a blocked task) reads the
// same list as its cause: one field serves both, as the Later row on a waypoint that states its proof reads the environment needs.
// X-DECISION: the read is closed-world over the bounded set the caller passes, so a record or an edge the read doesn't return counts as
// absent. A task without a prerequisite edge in the set is unblocked, and a prerequisite the set doesn't hold isn't completed, so its
// task isn't unblocked. The open-world reasoner would leave `unblocked` unknown, since an edge the read didn't return may exist.
/** Returns the states of each task of `read`, in the order the read states the tasks, or the refusal of the first cycle among the
 *  tasks' prerequisites, whose remedy opens the cycle's first record in the read's order. */
export function taskStates({ tasks, edges, verdicts, unresolved }: TTaskRead): TTaskStatesResult {
	const taskOf = new Map(tasks.map((task) => [keyOf(task), task]));
	const prerequisites = new Map<string, string[]>();
	const waypoints = new Map<string, string[]>();
	const replaced = new Set<string>();
	for (const { subject, rel, object } of edges) {
		const [from, to] = [keyOf(subject), keyOf(object)];
		if (isSubPropertyOf(rel, DEPENDS)) append(prerequisites, from, to);
		else if (isSubPropertyOf(rel, REPLACES) && from !== to) replaced.add(to);
		else if (isSubPropertyOf(rel, CONFORMS_TO)) append(waypoints, from, to);
	}
	const prerequisitesOf = (key: string): readonly string[] => prerequisites.get(key) ?? [];
	const order = [...taskOf.keys()];
	const cycle = stronglyConnected(order, prerequisitesOf).find((component) => component.length > 1 || prerequisitesOf(itemAt(component, 0)).includes(itemAt(component, 0)));
	if (cycle !== undefined) {
		const records = order.filter((key) => cycle.includes(key)).map((key) => addressOf(valueAt(taskOf, key, "a task of the cycle")));
		return { refused: { cause: REFUSAL_CAUSE.cycle, rel: DEPENDS, records }, remedy: individualRemedy(itemAt(records, 0)) };
	}
	const unresolvedOf = Map.groupBy(unresolved, ({ task }) => keyOf(task));
	const proved = new Set(verdicts.filter(({ verdict }) => verdict === VERDICT.proved).map(keyOf));
	const staleWaypoints = new Set(verdicts.filter(({ stale }) => stale).map(keyOf));
	return {
		tasks: tasks.map((task) => {
			const key = keyOf(task);
			const required = prerequisitesOf(key).map((prerequisite) => taskOf.get(prerequisite));
			const conformsTo = waypoints.get(key) ?? [];
			const unheld = unresolvedOf.get(key) ?? [];
			const held: Record<TTaskState, boolean> = {
				[TASK_STATE.open]: isOpen(task),
				[TASK_STATE.blocked]: isOpen(task) && (unheld.length > 0 || required.some((prerequisite) => prerequisite !== undefined && isOpen(prerequisite))),
				[TASK_STATE.unblocked]: isOpen(task) && unheld.length === 0 && required.every((prerequisite) => prerequisite?.actionStatus === QUEUED_STATUS.completed),
				[TASK_STATE.superseded]: replaced.has(key),
				[TASK_STATE.stale]: task.invalidation !== undefined || conformsTo.some((waypoint) => staleWaypoints.has(waypoint)),
				[TASK_STATE.verified]: conformsTo.length > 0 && conformsTo.every((waypoint) => proved.has(waypoint)),
			};
			return { ...addressOf(task), states: Object.values(TASK_STATE).filter((state) => held[state]), unresolved: unheld.map(({ prerequisite }) => addressOf(prerequisite)) };
		}),
	};
}
