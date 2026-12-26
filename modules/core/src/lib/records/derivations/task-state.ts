/**
 * The states of each task of a bounded read (`records/domains/task-state.ts`), derived from the predicates the read states. A task's
 * prerequisites are the objects of its edges whose rel is `time:intervalAfter` or a subproperty of it, such as `dcterms:requires` and
 * `dependsOn`, and those of each task it is part of through `schema:isPartOf`; a record replaces a task through `dcterms:replaces` or a subproperty; an
 * activity claims a task by naming it as its plan through `prov:hadPlan` or a subproperty; and a task conforms to a test through `dcterms:conformsTo` or a
 * subproperty. Each rel is read through `isSubPropertyOf`, so a relation a vocabulary declares under one of
 * them is read without a change here.
 */
import { LinkRelations, isSubPropertyOf } from "../../domains/link-relations.js";
import { individualRemedy, type TIndividualAddress } from "../../domains/references.js";
import { BELNAP_TOLD, VERDICT, belnapVerdict } from "../../domains/protocol.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { itemAt, valueAt } from "../../domains/item-at.js";
import { curieOf } from "../domains/unit.js";
import {
	REFUTABLE_STATES,
	TASK_STATE,
	type TInRead,
	type TTaskRead,
	type TTaskRecord,
	type TTaskState,
	type TTaskStatesResult,
	type TTestPart,
	type TTestVerdict,
} from "../domains/task-state.js";
import { stronglyConnected } from "./strongly-connected.js";
import { isTestCase } from "../../domains/earl.js";
import { relOfProperty } from "../../domains/domain-topology.js";
import { ACTION_STATUS, isUnfinished } from "../../domains/action-status.js";

const DEPENDS = LinkRelations.INTERVAL_AFTER.rel;
const REPLACES = LinkRelations.REPLACES.rel;
const CONFORMS_TO = LinkRelations.CONFORMS_TO.rel;
const PART_OF = LinkRelations.PART_OF.rel;
const HAD_PLAN = LinkRelations.HAD_PLAN.rel;

/** The verdict of parts taken together, as Belnap's conjunction of four values (C2): it is told true where each part is told true, and
 *  told false where any part is told false. A proved part is told true, a refuted one false, a contradiction both, and an unknown part or
 *  one without a verdict neither; no part leaves the conjunction told neither, so unknown. Stale where an invalidation flags a part. The
 *  unification derives its requirements' verdicts by the same conjunction through the reasoner (`modules/logic/src/rules/earl.n3`). */
export const verdictOfEach = (verdicts: readonly (Pick<TTestVerdict, "verdict" | "stale"> | undefined)[]): Pick<TTestVerdict, "verdict" | "stale"> => {
	const told = (value: "true" | "false") => (each: Pick<TTestVerdict, "verdict"> | undefined) =>
		each !== undefined && (BELNAP_TOLD[each.verdict] as readonly string[]).includes(value);
	const hasTrue = verdicts.length > 0 && verdicts.every(told("true"));
	return { verdict: belnapVerdict(hasTrue, verdicts.some(told("false"))), stale: verdicts.some((each) => each?.stale === true) };
};

/** Whether the records of the type `label`, which declares `properties`, hold task states: the EARL TestCase, whose own verdict verifies or refutes it, and
 *  each type that states a schema.org actionStatus. */
export const holdsTaskStates = (label: string, properties: Readonly<Record<string, Parameters<typeof relOfProperty>[0]>>): boolean =>
	isTestCase({ persistedAs: label }) || Object.values(properties).some((def) => isSubPropertyOf(relOfProperty(def), LinkRelations.ACTION_STATUS.rel));

/** Whether tests of the verdict `verdict` verify, refute or leave stale what conforms to them, a test case's own verdict among them. */
const heldByVerdict = ({ verdict, stale }: Pick<TTestVerdict, "verdict" | "stale">) => ({
	[TASK_STATE.stale]: stale,
	[TASK_STATE.verified]: verdict === VERDICT.proved,
	[TASK_STATE.refuted]: (BELNAP_TOLD[verdict] as readonly string[]).includes("false"),
});

/** The states a test case holds by its own latest verdict, in the order `TASK_STATE` states them. */
export const testStates = (verdict: Pick<TTestVerdict, "verdict" | "stale">): TTaskState[] => {
	const held: Partial<Record<TTaskState, boolean>> = heldByVerdict(verdict);
	return Object.values(TASK_STATE).filter((state) => held[state] === true);
};

const isRefutable = (state: TTaskState): state is TInRead["holds"][number] => (REFUTABLE_STATES as readonly TTaskState[]).includes(state);

/** Returns `states`, derived from the records a caller reads, as the caller is told them: whole where it reads every record, and where its read is `partial`, without those that a record it doesn't
 *  read could refute, which stand apart under `inRead`. */
export function toldStates(states: readonly TTaskState[], partial: boolean): { states: TTaskState[]; inRead?: TInRead } {
	const holds = partial ? states.filter(isRefutable) : [];
	return { states: states.filter((state) => !partial || !isRefutable(state)), ...(holds.length === 0 ? {} : { inRead: { holds } }) };
}

/** Returns the verdict of a test case or a requirement, derived from the records a caller reads, as the caller is told it: unknown where the read is `partial` and proves it. */
export function toldVerdict({ verdict, stale }: Pick<TTestVerdict, "verdict" | "stale">, partial: boolean): Pick<TTestPart, "verdict" | "stale" | "inRead"> {
	const { inRead } = toldStates(testStates({ verdict, stale }), partial);
	return inRead === undefined ? { verdict, stale } : { verdict: VERDICT.unknown, stale, inRead };
}

const keyOf = ({ persistedAs, id }: TIndividualAddress): string => curieOf({ label: persistedAs, id });
const addressOf = ({ persistedAs, id }: TIndividualAddress): TIndividualAddress => ({ persistedAs, id });
const isOpen = (task: TTaskRecord): boolean => isUnfinished(task.actionStatus);

/** Appends `value` to the list `key` holds in `lists`. */
const append = (lists: Map<string, string[]>, key: string, value: string): void => {
	const list = lists.get(key);
	if (list === undefined) lists.set(key, [value]);
	else list.push(value);
};

// X-DECISION: a task whose prerequisite the store doesn't hold as a record is blocked, and the state result lists that prerequisite with
// the task, so a view shows the remedy that creates or opens it. A planned feature whose prose requires such a task stops untested
// (`incompleteTasks`), through the result's `untested` field that a service that doesn't respond states as well.
// X-DECISION: the read is closed-world over the bounded set the caller passes, so a record or an edge the read doesn't return counts as
// absent. A task without a prerequisite edge in the set is unblocked, and a prerequisite the set doesn't hold isn't completed, so its
// task isn't unblocked. The open-world reasoner would leave `unblocked` unknown, since an edge the read didn't return may exist.
/** Returns the states of each task of `read`, in the order the read states the tasks, or the refusal of a cycle among the tasks'
 *  prerequisites, whose remedy opens the cycle's first record. The cycle is found and stated in the order of the tasks' keys, so the same
 *  prerequisites are refused in the same words whatever order the read states them in. */
export function taskStates({ tasks, edges, verdicts, unresolved }: TTaskRead): TTaskStatesResult {
	const taskOf = new Map(tasks.map((task) => [keyOf(task), task]));
	const prerequisites = new Map<string, string[]>();
	const tests = new Map<string, string[]>();
	const replaced = new Set<string>();
	const claimed = new Set<string>();
	const parentOf = new Map<string, string>();
	const parts = new Map<string, string[]>();
	for (const { subject, rel, object } of edges) {
		const [from, to] = [keyOf(subject), keyOf(object)];
		if (isSubPropertyOf(rel, DEPENDS)) append(prerequisites, from, to);
		else if (isSubPropertyOf(rel, PART_OF) && from !== to) {
			parentOf.set(from, to);
			append(parts, to, from);
		} else if (isSubPropertyOf(rel, REPLACES) && from !== to) replaced.add(to);
		else if (isSubPropertyOf(rel, HAD_PLAN)) claimed.add(to);
		else if (isSubPropertyOf(rel, CONFORMS_TO)) append(tests, from, to);
	}
	const prerequisitesOf = (key: string): readonly string[] => prerequisites.get(key) ?? [];
	const cycle = stronglyConnected([...taskOf.keys()].toSorted(), (key) => prerequisitesOf(key).toSorted()).find(
		(component) => component.length > 1 || prerequisitesOf(itemAt(component, 0)).includes(itemAt(component, 0)),
	);
	if (cycle !== undefined) {
		const records = cycle.toSorted().map((key) => addressOf(valueAt(taskOf, key, "a task of the cycle")));
		return { refused: { cause: REFUSAL_CAUSE.cycle, rel: DEPENDS, records }, remedy: individualRemedy(itemAt(records, 0)) };
	}
	/** The tasks `key` is part of, nearest first, stopping where the parts form a cycle. */
	const ancestorsOf = (key: string): string[] => {
		const ancestors: string[] = [];
		for (let parent = parentOf.get(key); parent !== undefined && parent !== key && !ancestors.includes(parent); parent = parentOf.get(parent)) ancestors.push(parent);
		return ancestors;
	};
	/** Whether the task `key` is completed: its actionStatus is completed and each of its parts is completed. */
	const isCompleted = (key: string, within: ReadonlySet<string> = new Set()): boolean =>
		taskOf.get(key)?.actionStatus === ACTION_STATUS.completed && (parts.get(key) ?? []).every((part) => !within.has(part) && isCompleted(part, new Set([...within, key])));
	/** The address of the prerequisite `prerequisite`, a task the read holds. */
	const addressHeld = (prerequisite: string): TIndividualAddress => addressOf(valueAt(taskOf, prerequisite, "a prerequisite the read holds"));
	const unresolvedOf = Map.groupBy(unresolved, ({ task }) => keyOf(task));
	const verdictOf = new Map(verdicts.map((verdict) => [keyOf(verdict), verdict]));
	return {
		tasks: tasks.map((task) => {
			const key = keyOf(task);
			const within = [key, ...ancestorsOf(key)];
			const required = [...new Set(within.flatMap(prerequisitesOf))];
			const prerequisites = required.filter((prerequisite) => taskOf.has(prerequisite));
			const waitsFor = prerequisites.filter((prerequisite) => !isCompleted(prerequisite));
			const unheld = within.flatMap((held) => unresolvedOf.get(held) ?? []);
			const unblocked = isOpen(task) && unheld.length === 0 && required.every((prerequisite) => isCompleted(prerequisite));
			const tested = heldByVerdict(verdictOfEach((tests.get(key) ?? []).map((test) => verdictOf.get(test))));
			const held: Record<TTaskState, boolean> = {
				[TASK_STATE.open]: isOpen(task),
				[TASK_STATE.blocked]: isOpen(task) && (unheld.length > 0 || waitsFor.length > 0),
				[TASK_STATE.unblocked]: unblocked,
				[TASK_STATE.ready]:
					unblocked && !replaced.has(key) && !claimed.has(key) && task.actionStatus === ACTION_STATUS.potential && (parts.get(key) ?? []).every((part) => isCompleted(part)),
				[TASK_STATE.superseded]: replaced.has(key),
				...tested,
				[TASK_STATE.stale]: task.invalidation !== undefined || tested[TASK_STATE.stale],
			};
			return {
				...addressOf(task),
				states: Object.values(TASK_STATE).filter((state) => held[state]),
				prerequisites: prerequisites.map(addressHeld),
				waitsFor: waitsFor.map(addressHeld),
				unresolved: unheld.map(({ prerequisite }) => ({ cause: REFUSAL_CAUSE.unheld, ref: addressOf(prerequisite) })),
			};
		}),
	};
}
