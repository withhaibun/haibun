/**
 * The part of a graph that is about one record, in every scene that opens on one. An edge leads from a record to what it rests on, as a delegation leads to its parent
 * and to its holder, so the way to a record's root is along the edges and what was made under it is against them.
 */

import type { TNodeNotes } from "../../../domains/graph-model.js";

/** The record a graph is about, by its id. `readers` holds the delegations that allow reading it, where the graph is about who may read it. */
export type TGraphAbout = { readonly id: string; readonly readers?: readonly string[] };

type TDirected = { readonly from: string; readonly to: string };

/** Adds to `reached` each record that `next` leads to from `starts`, through any number of links. */
function follow(starts: Iterable<string>, next: ReadonlyMap<string, readonly string[]>, reached: Set<string>): Set<string> {
	const waiting = [...starts];
	for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
		if (reached.has(at)) continue;
		reached.add(at);
		waiting.push(...(next.get(at) ?? []));
	}
	return reached;
}

const ends = (edges: readonly TDirected[], by: keyof TDirected, end: keyof TDirected): ReadonlyMap<string, readonly string[]> =>
	new Map([...Map.groupBy(edges, (edge) => edge[by])].map(([id, held]) => [id, held.map((edge) => edge[end])]));

// X-DECISION: a graph about a record holds each record that leads to it and all that those rest on. Another record that rests on the same parent isn't among them, since it
// says nothing of the record. A graph about who reads a record starts from the delegations that allow it, so the record's own links and the delegations made under a
// reader's, which may allow less, aren't among them either.
/** Returns the ids of the records of `edges` that are about the record `about` names. A record that `notes` name on other nodes is stated there, so the graph is about those nodes in its place. */
export function recordsAbout({ id, readers }: TGraphAbout, edges: readonly TDirected[], notes: TNodeNotes): ReadonlySet<string> {
	const onward = ends(edges, "from", "to");
	if (readers !== undefined) return follow(readers, onward, new Set([id]));
	const naming = [...notes].flatMap(([node, { names }]) => (names.some(({ record }) => record.id === id) ? [node] : []));
	return follow(follow(naming.length === 0 ? [id] : naming, ends(edges, "to", "from"), new Set()), onward, new Set());
}
