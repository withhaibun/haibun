/**
 * A projected graph (the domain chain, a goal's paths) as the quads the graph scene draws. Each node is a subject whose
 * type is its kind, whose title is its label and whose description is its hint, where it states one; each edge is a quad from its source to its target, whose predicate is
 * the edge's label. The scene draws only quads, so a view showing a projection shows it with the scene and its controls.
 */
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { kindOfEdge, kindOfNode, type TGraphShape } from "../domains/graph.js";

/** The message for an edge that names a node the graph doesn't hold. */
export const edgeNamesUnheldNodeRefusal = (id: string): string => `graph edge names node "${id}", which the graph does not hold`;

/** The quads of a projected graph, and one cluster per kind titling each of its nodes. */
export function graphToQuads(graph: TGraphShape): { quads: TQuad[]; clusters: TCluster[] } {
	const kinds = new Map(graph.nodes.map((node) => [node.id, kindOfNode(node)]));
	const kindOf = (id: string): string => {
		const kind = kinds.get(id);
		if (kind === undefined) throw new Error(edgeNamesUnheldNodeRefusal(id));
		return kind;
	};
	// X-DECISION: a projected graph is drawn and not stored. It states the steps, waypoints and goals of what its view already read, so each
	// of its quads states the unrestricted level, which every reader of the view reads.
	const accessLevel = Access.unrestricted;
	const quads: TQuad[] = graph.nodes.flatMap((node) => {
		const literal = (predicate: string, object: string): TQuad => ({ subject: node.id, predicate, object, namedGraph: kindOf(node.id), timestamp: 0, accessLevel });
		return [literal(LinkRelations.NAME.rel, node.label), ...(node.hint === undefined ? [] : [literal(LinkRelations.DESCRIPTION.rel, node.hint)])];
	});
	for (const edge of graph.edges) {
		// An edge's predicate is its label, else its relation, else its kind.
		const predicate = edge.label ?? edge.rel ?? kindOfEdge(edge);
		quads.push({ subject: edge.from, predicate, object: edge.to, namedGraph: kindOf(edge.from), objectType: kindOf(edge.to), timestamp: 0, accessLevel });
	}
	const byKind = new Map<string, TGraphShape["nodes"]>();
	for (const node of graph.nodes) {
		const kind = byKind.get(kindOf(node.id));
		if (kind === undefined) byKind.set(kindOf(node.id), [node]);
		else kind.push(node);
	}
	const clusters: TCluster[] = [...byKind].map(([type, nodes]) => ({
		type,
		totalCount: nodes.length,
		sampledCount: nodes.length,
		omittedCount: 0,
		sampledSubjects: nodes.map((node) => node.id),
		displayLabels: Object.fromEntries(nodes.map((node) => [node.id, node.label])),
	}));
	return { quads, clusters };
}
