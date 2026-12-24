/**
 * The task states a view reads beside its records (core `task-state.ts`), as a view takes them: the values stated of each record by its id, and the
 * read's refusal as the page shows it, with its cause and its remedy.
 */
import { refusalSaid } from "@haibun/core/lib/rpc-wire.js";
import { TASK_UNRESOLVED_FIELD, type TTaskStates, type TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { UnheldCauseSchema, type TUnheldCause } from "@haibun/core/lib/domains/refusal.js";
import type { TPageRefusal } from "../domains/refusal.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { INVALIDATION_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { isSubPropertyOf, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { endsFeature, mayArrive } from "./reference.js";
import type { THypermediaConcern } from "@haibun/core/lib/domains/hypermedia.js";

/** What a view shows of a read of task states: the values the read states of each record (its states and its prerequisites) by its id,
 *  each prerequisite a task states that the store doesn't hold as a record, and the read's refusal where it was refused. */
export type TTaskStatesShown = { readonly statesOf: ReadonlyMap<string, TTaskStates>; readonly unresolved: readonly TUnresolved[]; readonly refusal: TPageRefusal | undefined };

/** The prerequisites a row of a page carries under `TASK_UNRESOLVED_FIELD`, each as its cause, or none where the row's read doesn't state them. */
export const unresolvedOfRow = (row: Readonly<Record<string, unknown>>): TUnheldCause[] =>
	row[TASK_UNRESOLVED_FIELD] === undefined ? [] : UnheldCauseSchema.array().parse(row[TASK_UNRESOLVED_FIELD]);

/** A prerequisite the store doesn't hold as a record, with its cause and the tasks that require it. */
export type TUnresolved = TIndividualAddress & { cause: TUnheldCause; requiredBy: readonly TIndividualAddress[] };

/** Each distinct prerequisite of `tasks`' unresolved prerequisites, in the order the tasks state them, with the tasks that state each. */
function distinctUnresolved(tasks: readonly TTaskStates[]): TUnresolved[] {
	const held = new Map<string, TUnresolved>();
	for (const { persistedAs, id, unresolved } of tasks)
		for (const cause of unresolved) {
			const key = `${cause.ref.persistedAs}:${cause.ref.id}`;
			const prior = held.get(key);
			held.set(key, { ...cause.ref, cause, requiredBy: [...(prior?.requiredBy ?? []), { persistedAs, id }] });
		}
	return [...held.values()];
}

/** Returns what a view shows of `read`. A read that didn't take place, as where the graph the page holds returned the snapshot, states
 *  no record's states and no refusal. */
export function taskStatesShown(read: TTaskStatesRead | undefined): TTaskStatesShown {
	if (read === undefined) return { statesOf: new Map(), unresolved: [], refusal: undefined };
	if ("refused" in read) return { statesOf: new Map(), unresolved: [], refusal: { refused: read.refused, remedy: read.remedy, error: refusalSaid(read.refused, read.remedy) } };
	return { statesOf: new Map(read.tasks.map((task) => [task.id, task])), unresolved: distinctUnresolved(read.tasks), refusal: undefined };
}

/** Relations through which another record changes a task's derived states (parts, replacements, and open-activity claims). */
const TASK_STATE_REACHING_RELS = [LinkRelations.PART_OF.rel, LinkRelations.REPLACES.rel, LinkRelations.HAD_PLAN.rel] as const;

/** The persisted types of `persisted` whose declared edges reach one of `targets` through a relation that task states read. */
const reachingTypes = (persisted: Readonly<Record<string, Pick<THypermediaConcern, "edges">>>, targets: ReadonlySet<string>): string[] =>
	Object.entries(persisted)
		.filter(([, { edges }]) =>
			Object.values(edges).some(
				(edge) => TASK_STATE_REACHING_RELS.some((ancestor) => isSubPropertyOf(edge.rel, ancestor)) && (edge.open || edge.targets.some((target) => targets.has(target))),
			),
		)
		.map(([label]) => label);

/** Whether `quads` change what `read` derived: a quad of a type whose records hold task states, of a type whose declared edges reach
 *  one through `isPartOf`, `replaces` or `hadPlan`, of an invalidation, or of an EARL assertion. A record of a type that states
 *  actionStatus without being a task, as actuality's step records, holds no states, so its type's quads don't change any. A test case's
 *  first assertion gives it its states, so a read of one changes with an assertion. Another read that holds no states, was refused, or
 *  didn't take place is read again through its remedy or the next snapshot, not on each quad. The end of a feature changes a read that
 *  states a record a later step may still write. */
export function changesTaskStates(read: TTaskStatesRead | undefined, quads: readonly TQuad[], persisted: Readonly<Record<string, Pick<THypermediaConcern, "edges">>>): boolean {
	if (read === undefined || "refused" in read) return false;
	const taskTypes = read.tasks.filter(({ persistedAs, states }) => states.length > 0 || persistedAs === EARL_LABEL.testCase).map(({ persistedAs }) => persistedAs);
	if (taskTypes.length === 0) return false;
	const types = new Set<string>(taskTypes);
	const graphs = new Set<string>([INVALIDATION_LABEL, EARL_LABEL.assertion, ...types, ...reachingTypes(persisted, types)]);
	return quads.some(({ namedGraph }) => graphs.has(namedGraph)) || (endsFeature(quads) && read.tasks.some(({ unresolved }) => unresolved.some(mayArrive)));
}

/** Whether the records of `concern` hold task states: whether it is the EARL TestCase, or declares a property whose relation is beneath
 *  schema.org actionStatus. */
export const holdsTaskStates = (concern: Pick<THypermediaConcern, "label" | "properties">): boolean =>
	concern.label === EARL_LABEL.testCase || Object.values(concern.properties).some(({ rel }) => isSubPropertyOf(rel, LinkRelations.ACTION_STATUS.rel));

/** The types whose changes change the task states of `label`'s records: its own, any type declaring an edge beneath `isPartOf`,
 *  `replaces` or `hadPlan` to it, the invalidations and the EARL assertions. */
export const taskStatesReads = (label: string, persisted: Readonly<Record<string, Pick<THypermediaConcern, "edges">>>): ReadonlySet<string> =>
	new Set([label, INVALIDATION_LABEL, EARL_LABEL.assertion, ...reachingTypes(persisted, new Set([label]))]);
