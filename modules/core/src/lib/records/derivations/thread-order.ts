/**
 * The order of a threaded type's records by thread (`THREAD_ORDER`), as a store of held records orders them. A record's head is the
 * oldest of its ancestors along the type's thread edges that lie in a sink component: one whose every ancestor reaches it back,
 * which a root alone forms and a closed cycle of replies forms whole, so a cycle also has one head. A thread's latest
 * time is the latest time among the records it heads. The threads stand by their latest time, newest first, then by their head's
 * id, and a thread's records by their own time, oldest first, then by their id. The graph store's statement orders by the same rule.
 */
import { compareHeld } from "../../steps/domains/quad-types.js";
import { valueAt } from "../../domains/item-at.js";

/** A record as the order reads it: its id, its time, and the ids of the records of its type its thread edges reach. */
export type TThreaded = { id: string; time: unknown; parents: readonly string[] };

/** Returns `records` in thread order. */
export function threadOrdered<T extends TThreaded>(records: readonly T[]): T[] {
	const byId = new Map(records.map((record) => [record.id, record]));
	const ancestors = new Map(records.map((record) => [record.id, ancestorsOf(record.id, byId)]));
	const ancestorsOfId = (id: string): Set<string> => valueAt(ancestors, id, "the ancestors of a record");
	// Whether a record lies in a sink component, read once for each record, since the head of each of its descendants reads it again.
	const sinks = new Map<string, boolean>();
	const inSink = (id: string): boolean => {
		const known = sinks.get(id);
		if (known !== undefined) return known;
		const sink = [...ancestorsOfId(id)].every((ancestor) => ancestorsOfId(ancestor).has(id));
		sinks.set(id, sink);
		return sink;
	};
	const older = (a: T, b: T): number => compareHeld(a.time, b.time) || compareHeld(a.id, b.id);
	const headOf = new Map(
		records.map((record) => {
			const head = [...ancestorsOfId(record.id)]
				.filter(inSink)
				.map((id) => valueAt(byId, id, "a record of the thread"))
				.sort(older)[0];
			if (head === undefined) throw new Error(`the record ${record.id} doesn't reach a head of its thread, which its own ancestors always hold`);
			return [record.id, head] as const;
		}),
	);
	const headIdOf = (record: T): string => valueAt(headOf, record.id, "the head of a record").id;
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

/** Returns the ids of the record `id` and every record its thread edges reach among `byId`, each once, so a cycle ends. */
function ancestorsOf(id: string, byId: ReadonlyMap<string, TThreaded>): Set<string> {
	const seen = new Set<string>([id]);
	const waiting = [id];
	for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
		for (const parent of valueAt(byId, next, "a record of the thread").parents) {
			if (seen.has(parent) || !byId.has(parent)) continue;
			seen.add(parent);
			waiting.push(parent);
		}
	}
	return seen;
}
