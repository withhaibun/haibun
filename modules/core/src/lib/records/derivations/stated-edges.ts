/** The edges a read states of one record: their order, and the first of them where the record holds more than the read takes. A sample and a page bound a record's edges by this one rule. */
import { isSubPropertyOf, LinkRelations } from "../../domains/resources.js";
import type { TQuerySurface } from "../../domains/query-surface.js";

/** The relations through which a graph places a record, in the order a read states them: the whole it is part of, the record before it, the record it replies to, and its parties. */
const PLACING_RELATIONS = [LinkRelations.PART_OF.rel, LinkRelations.PRECEDED_BY.rel, LinkRelations.IN_REPLY_TO.rel, LinkRelations.IN_ROLE_OF.rel];

/** Returns `edges` in the order in which a read states a record's edges: those that place the record, in the order of `PLACING_RELATIONS`, then the others, each by name.
 *  `surfaces` are those of the types that hold the edges, and classify each edge a type declares under a name of its own. Every store bounds a record's edges in this order. */
export function statedEdgeOrder(edges: readonly string[], surfaces: ReadonlyArray<Pick<TQuerySurface, "rels"> | undefined>): string[] {
	const placeOf = (edge: string): number => {
		const rels = [edge, ...surfaces.flatMap((surface) => surface?.rels[edge] ?? [])];
		const place = PLACING_RELATIONS.findIndex((placing) => rels.some((rel) => isSubPropertyOf(rel, placing)));
		return place === -1 ? PLACING_RELATIONS.length : place;
	};
	return [...edges].sort().sort((a, b) => placeOf(a) - placeOf(b));
}

/** Returns the first `taking` of one record's `edges` and the rest: the edges as held where the record holds no more than `taking`, else by `statedEdgeOrder` of the relation that
 *  `relationOf` reads of each, and then in the order held. */
export function firstEdges<E>(
	edges: readonly E[],
	relationOf: (edge: E) => string,
	surface: Pick<TQuerySurface, "rels"> | undefined,
	taking: number,
): { first: readonly E[]; rest: readonly E[] } {
	if (edges.length <= taking) return { first: edges, rest: [] };
	const byRelation = Map.groupBy(edges, relationOf);
	const ordered = statedEdgeOrder([...byRelation.keys()], [surface]).flatMap((relation) => byRelation.get(relation) ?? []);
	return { first: ordered.slice(0, taking), rest: ordered.slice(taking) };
}
