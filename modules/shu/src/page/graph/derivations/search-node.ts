/**
 * The node a search draws: one virtual node that states the search's words and is linked to every node the search found, so a
 * found node is read by that link rather than by a colour or a glow. The node is scene content, never a record and never a quad,
 * and stands at the centre of the found nodes it links, where the ego overlay draws it as it draws a hovered node
 * (`components/ego-overlay.ts`) and brings each found node outside the view in as a chip at the view's edge.
 */
import { isPlaced, type FGLink, type FGNode, type XYZ } from "../domains/graph-types.js";

/** The search node's id: a place in the scene that no record's subject can hold. */
export const SEARCH_NODE_ID = "~search";
/** The search node's kind: scene content, so no type colours it as a record's mark is coloured. */
export const SEARCH_NODE_TYPE = "~search";
/** What the link from the search node to each found node states. */
export const SEARCH_LINK_PREDICATE = "found";

/** The search's virtual node: it states `words`, stands at the centre of the found nodes, and links to each of them that
 *  `nodeMap` holds placed. Undefined where none is placed, since the node stands among the nodes it found. */
export function searchNodeOf(words: string, found: readonly string[], nodeMap: Map<string, FGNode>): { node: FGNode & XYZ; links: FGLink[] } | undefined {
	const placed = found.flatMap((id) => {
		const node = nodeMap.get(id);
		return node !== undefined && isPlaced(node) ? [node] : [];
	});
	if (placed.length === 0) return undefined;
	const sums = placed.reduce((acc, n) => ({ x: acc.x + n.x, y: acc.y + n.y, z: acc.z + n.z }), { x: 0, y: 0, z: 0 });
	return {
		node: { id: SEARCH_NODE_ID, name: words, type: SEARCH_NODE_TYPE, x: sums.x / placed.length, y: sums.y / placed.length, z: sums.z / placed.length },
		links: placed.map((n) => ({ source: SEARCH_NODE_ID, target: n.id, predicate: SEARCH_LINK_PREDICATE })),
	};
}
