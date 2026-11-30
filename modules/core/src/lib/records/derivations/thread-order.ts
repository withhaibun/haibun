/**
 * The order of a threaded type's records by thread (`THREAD_ORDER`), as a store of held records orders them. A record's head is the
 * oldest of its ancestors along the type's thread edges that lie in a sink component: one whose every ancestor reaches it back,
 * which a root alone forms and a closed cycle of replies forms whole, so a cycle also has one head. A thread's latest
 * time is the latest time among the records it heads. The threads stand by their latest time, newest first, then by their head's
 * id, and a thread's records by their own time, oldest first, then by their id. The graph store's statement orders by the same rule.
 */
import { compareHeld } from "../../steps/domains/quad-types.js";
import { itemAt, valueAt } from "../../domains/item-at.js";
import { stronglyConnected } from "./strongly-connected.js";

/** A record as the order reads it: its id, its time, and the ids of the records of its type its thread edges reach. */
export type TThreaded = { id: string; time: unknown; parents: readonly string[] };

/** Returns `records` in thread order, in O(records + thread edges): the strongly connected components of the thread edges hold each
 *  sink component, whose head is its oldest record, before each component that reaches it, whose head is the oldest head among the
 *  components it reaches. */
export function threadOrdered<T extends TThreaded>(records: readonly T[]): T[] {
	const byId = new Map(records.map((record) => [record.id, record]));
	const recordOf = (id: string): T => valueAt(byId, id, "a record of the thread");
	const parentsOf = (id: string): readonly string[] => recordOf(id).parents;
	const older = (a: T, b: T): number => compareHeld(a.time, b.time) || compareHeld(a.id, b.id);
	const oldest = (candidates: T[]): T => itemAt(candidates.sort(older), 0);
	const components = stronglyConnected(
		records.map(({ id }) => id),
		parentsOf,
	);
	const componentOf = new Map(components.flatMap((members, at) => members.map((id) => [id, at] as const)));
	const heads: T[] = [];
	for (const [at, members] of components.entries()) {
		const reached = new Set(
			members.flatMap((id) =>
				parentsOf(id).flatMap((parent) => {
					const one = componentOf.get(parent);
					return one === undefined || one === at ? [] : [one];
				}),
			),
		);
		heads.push(oldest(reached.size === 0 ? members.map(recordOf) : [...reached].map((one) => itemAt(heads, one))));
	}
	const headIdOf = (record: T): string => itemAt(heads, valueAt(componentOf, record.id, "the component of a record")).id;
	const latest = new Map<string, unknown>();
	for (const record of records) {
		const head = headIdOf(record);
		if (!latest.has(head) || compareHeld(record.time, latest.get(head)) > 0) latest.set(head, record.time);
	}
	// Each record's thread, read once before the sort compares records.
	const threadOf = new Map(records.map((record) => [record.id, { head: headIdOf(record), latest: latest.get(headIdOf(record)) }] as const));
	const thread = (record: T) => valueAt(threadOf, record.id, "the thread of a record");
	return [...records].sort((a, b) => {
		const [ta, tb] = [thread(a), thread(b)];
		return compareHeld(tb.latest, ta.latest) || compareHeld(ta.head, tb.head) || older(a, b);
	});
}
