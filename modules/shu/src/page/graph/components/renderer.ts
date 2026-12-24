// How a graph is shown, as an interface. The scene computes the placed nodes and links; a renderer displays them.
// A renderer doesn't hold a second model: a renderer is handed what the pipeline already produced, and what it displayed is read back
// through the scene's own snapshot (inspect).

import type { FGNode } from "../domains/graph-types.js";
import type { TDrawn, TGraphRenderer } from "../ports.js";

/** One sentence describing a drawn graph, with per-type counts: the shared text the SVG still's `<desc>` and the
 *  accessible document's status line both use, so every medium describes the graph in the same words. */
export function graphSummary({ nodes, links }: TDrawn): string {
	const counts = new Map<string, number>();
	for (const n of nodes) {
		const counted = counts.get(n.type);
		counts.set(n.type, counted === undefined ? 1 : counted + 1); // the first node of its type counts one
	}
	const types = [...counts]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([t, c]) => `${c} ${t}`)
		.join(", ");
	return `${nodes.length} nodes${types ? ` (${types})` : ""} and ${links.length} links`;
}

/** One renderer driving several media: the scene draws once and every medium shows it (WebGL and the accessible
 *  document). Each call forwards to every medium in order. */
export function compositeRenderer(...media: TGraphRenderer[]): TGraphRenderer {
	return {
		size(width: number, height: number): void {
			for (const m of media) m.size(width, height);
		},
		draw(drawn: TDrawn): void {
			for (const m of media) m.draw(drawn);
		},
		rebuildNodes(): void {
			for (const m of media) m.rebuildNodes();
		},
	};
}

/** The part of the graph library a renderer uses: the feed, the size, and the node-object factory it caches by
 *  reference. A subset of FGInstance rather than that whole interface, so the renderer depends only on what it calls. */
type TGraphLib = { graphData(data: TDrawn): unknown; width(w: number): { height(h: number): unknown }; nodeThreeObject(fn: (n: FGNode) => unknown): unknown };

/**
 * The library-backed renderer: the graph is shown in WebGL. The library caches each node's object and re-runs the factory
 * only when the accessor it is given is a different function, so a rebuild passes a new one, passing the same function
 * leaves every node with the shape it already had, which is a pinned node that never gets its frame.
 */
export function threeRenderer(graph: TGraphLib, nodeObject: (n: FGNode) => unknown): TGraphRenderer {
	return {
		size: (width, height) => void graph.width(width).height(height),
		draw: (drawn) => void graph.graphData(drawn),
		rebuildNodes: () => void graph.nodeThreeObject((n) => nodeObject(n)),
	};
}
