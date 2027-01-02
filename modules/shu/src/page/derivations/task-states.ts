/**
 * The task states a view reads beside its records (core `task-state.ts`), as a view takes them: the values stated of each record by its id, and the
 * read's refusal as the page shows it, with its cause and its remedy.
 */
import { TASK_UNRESOLVED_FIELD, type TInRead, type TTaskStates, type TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { UnheldCauseSchema, type TUnheldCause } from "@haibun/core/lib/domains/refusal.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { pageRefusal } from "./refusal.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { INVALIDATION_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { isSubPropertyOf, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { endsFeature, mayArrive } from "./reference.js";
import type { THypermediaConcern } from "@haibun/core/lib/domains/hypermedia.js";

/** Returns what the records a reader may read state, in the words every view shows beside a verdict or states that the reader isn't told. */
export const inReadSaid = ({ holds }: TInRead): string => `${holds.join(", ")} in the records that can be read here`;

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
	if ("refused" in read) return { statesOf: new Map(), unresolved: [], refusal: pageRefusal(read) };
	return { statesOf: new Map(read.tasks.map((task) => [task.id, task])), unresolved: distinctUnresolved(read.tasks), refusal: undefined };
}

/**
 * Returns `quads` with an edge from each record to each test its read of task states states it conforms to: a record that names the document of
 * its tests stores no edge to them, so the read derives it. An edge to a test that the record itself names is stored, and isn't stated twice.
 */
export function withTestEdges(quads: TQuad[], read: TTaskStatesRead | undefined): TQuad[] {
	const tested = read === undefined || "refused" in read ? [] : read.tasks.filter(({ tests }) => tests.length > 0);
	if (tested.length === 0) return quads;
	const statedOf = new Map(tested.map(({ persistedAs, id }): [string, TQuad[]] => [curieOf({ label: persistedAs, id }), []]));
	for (const quad of quads) statedOf.get(curieOf({ label: quad.namedGraph, id: quad.subject }))?.push(quad);
	const derived = tested.flatMap(({ persistedAs, id, tests }) => {
		const stated = statedOf.get(curieOf({ label: persistedAs, id })) ?? [];
		const [first] = stated;
		if (first === undefined) return [];
		const { subject, namedGraph, timestamp, accessLevel } = first;
		return tests
			.filter((test) => !stated.some(({ object, objectType }) => object === test.id && objectType === test.persistedAs))
			.map((test): TQuad => ({ subject, namedGraph, timestamp, accessLevel, predicate: LinkRelations.CONFORMS_TO.rel, object: test.id, objectType: test.persistedAs }));
	});
	return derived.length === 0 ? quads : [...quads, ...derived];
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
 *  one through `isPartOf`, `replaces` or `hadPlan`, of an invalidation, or of an EARL assertion. A record of actuality itself, as a step's,
 *  states an actionStatus without being a task, so its type's quads don't change any. A record without a state holds one once an assertion
 *  gives a test of it a verdict. A read that was refused or didn't take place is read again through its remedy or the next snapshot, not on
 *  each quad. The end of a feature changes a read that states a record a later step may still write. */
export function changesTaskStates(
	read: TTaskStatesRead | undefined,
	quads: readonly TQuad[],
	persisted: Readonly<Record<string, Pick<THypermediaConcern, "edges" | "instrumentation">>>,
): boolean {
	if (read === undefined || "refused" in read) return false;
	const types = read.tasks.flatMap(({ persistedAs }) => (persisted[persistedAs]?.instrumentation === true ? [] : [persistedAs]));
	if (types.length === 0) return false;
	const graphs = taskStatesReads(types, persisted);
	return quads.some(({ namedGraph }) => graphs.has(namedGraph)) || (endsFeature(quads) && read.tasks.some(({ unresolved }) => unresolved.some(mayArrive)));
}

/** The types whose changes change the task states of the records of `labels`: their own, any type declaring an edge beneath `isPartOf`,
 *  `replaces` or `hadPlan` to one, the invalidations and the EARL assertions. */
export const taskStatesReads = (labels: readonly string[], persisted: Readonly<Record<string, Pick<THypermediaConcern, "edges">>>): ReadonlySet<string> =>
	new Set([...labels, INVALIDATION_LABEL, EARL_LABEL.assertion, ...reachingTypes(persisted, new Set(labels))]);
