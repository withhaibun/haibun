/** Breadth-first traversal of graph edges, in either direction: what a drag takes with a node, and the spanning forest a tree layout takes. Pure and dependency-free. */

export type TComponentEdge = { readonly source: string; readonly target: string };

/** Walks `edges` from each of `roots` not yet reached, to at most `maxHops` steps from it. Returns the nodes reached, and each edge that first reached a node, from the node it was reached from. */
export function breadthFirst<E extends TComponentEdge>(
	roots: Iterable<string>,
	edges: Iterable<E>,
	maxHops = Number.POSITIVE_INFINITY,
): { reached: Set<string>; tree: Array<{ from: string; to: string; edge: E }> } {
	const adj = new Map<string, Array<{ to: string; edge: E }>>();
	const link = (from: string, to: string, edge: E): void => {
		const list = adj.get(from);
		if (list !== undefined) list.push({ to, edge });
		else adj.set(from, [{ to, edge }]);
	};
	for (const edge of edges) {
		if (edge.source === edge.target) continue;
		link(edge.source, edge.target, edge);
		link(edge.target, edge.source, edge);
	}
	const reached = new Set<string>();
	const tree: Array<{ from: string; to: string; edge: E }> = [];
	for (const root of roots) {
		if (reached.has(root)) continue;
		reached.add(root);
		const queue: Array<readonly [string, number]> = [[root, 0]];
		for (let i = 0; i < queue.length; i++) {
			const [from, depth] = queue[i] as readonly [string, number];
			if (depth >= maxHops) continue;
			for (const { to, edge } of adj.get(from) ?? []) {
				if (reached.has(to)) continue;
				reached.add(to);
				tree.push({ from, to, edge });
				queue.push([to, depth + 1]);
			}
		}
	}
	return { reached, tree };
}

/** Return the set of node ids reachable from `rootId` by traversing `edges` in either direction within `maxHops` steps. Always includes `rootId`. */
export const connectedComponentOf = (rootId: string, edges: Iterable<TComponentEdge>, maxHops = Number.POSITIVE_INFINITY): Set<string> =>
	breadthFirst([rootId], edges, maxHops).reached;
