/**
 * Undirected connected-component traversal over graph edges, used when dragging a node so its associated nodes
 * move with it as one unit. Pure and dependency-free.
 */

export type TComponentEdge = { readonly source: string; readonly target: string };

/** Return the set of node ids reachable from `rootId` by traversing `edges` in either direction. Always includes `rootId`. */
export function connectedComponentOf(rootId: string, edges: Iterable<TComponentEdge>): Set<string> {
	const adj = new Map<string, string[]>();
	const link = (a: string, b: string): void => {
		const list = adj.get(a);
		if (list !== undefined) list.push(b);
		else adj.set(a, [b]);
	};
	for (const e of edges) {
		if (e.source === e.target) continue;
		link(e.source, e.target);
		link(e.target, e.source);
	}
	const visited = new Set<string>([rootId]);
	const queue = [rootId];
	for (let i = 0; i < queue.length; i++) {
		const current = queue[i];
		if (current === undefined) continue;
		for (const next of adj.get(current) ?? []) {
			if (visited.has(next)) continue;
			visited.add(next);
			queue.push(next);
		}
	}
	return visited;
}
