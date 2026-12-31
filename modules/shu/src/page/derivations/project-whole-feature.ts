/**
 * Pure projection of the whole feature into the `TGraph` of its review path: each feature as its criterion, numbered in the order a review follows, with the concerns it wrote and those it read, so each
 * concern links the features that share it. A concern that no feature writes joins none, so the entry names it and the graph doesn't draw it.
 */
import type { TCriterion } from "@haibun/core/lib/domains/goal-resolution.js";
import { REACHED, type TShared, type TWholeFeature } from "@haibun/core/lib/domains/whole-feature.js";
import { valueAt } from "@haibun/core/lib/domains/item-at.js";
import { EDGE_KIND, NODE_KIND, type TGraph, type TGraphNode } from "../domains/graph.js";
import type { TNodeLinks } from "./node-links.js";
import { criterionNode, criterionNodeId } from "./project-criterion-path.js";
import { EdgeBag } from "./project-goal-paths.js";
import { recordSaid } from "./record-said.js";

/** What an edge of the whole feature states: a feature wrote a concern, a concern was read by a feature, or a review reads one feature before another, whose reads reach what it wrote. */
export const WHOLE_EDGE = { [REACHED.generated]: "wrote", [REACHED.used]: "read by", before: "before" } as const;

const sharedNode = (shared: TShared, nameOf: (domain: string) => string, links: TNodeLinks): TGraphNode =>
	"concern" in shared
		? { id: `domain:${shared.concern}`, label: nameOf(shared.concern), kind: NODE_KIND.composite, link: links("domain", shared.concern) }
		: { id: `record:${JSON.stringify(shared.record)}`, label: recordSaid(shared.record), kind: NODE_KIND.resource, link: links("record", shared.record) };

/** The graph of `whole` among the `criteria` of its unification. `nameOf` names a concern by its domain. */
export function projectWholeFeature({ path, reaches }: TWholeFeature, criteria: ReadonlyMap<string, TCriterion>, nameOf: (domain: string) => string, links: TNodeLinks): TGraph {
	const edges = new EdgeBag();
	const stops = path.map(({ criterion }, at): TGraphNode => {
		const node = criterionNode(valueAt(criteria, criterion, "the criteria of the unification"), links);
		return { ...node, label: `${at + 1}. ${node.label}` };
	});
	const nodes = new Map(stops.map((node) => [node.id, node]));
	for (const { criterion, after } of path)
		for (const earlier of after) edges.add({ from: criterionNodeId(earlier), to: criterionNodeId(criterion), kind: EDGE_KIND.context, label: WHOLE_EDGE.before });
	for (const { criterion, did, of } of reaches) {
		const node = sharedNode(of, nameOf, links);
		nodes.set(node.id, node);
		const [from, to] = did === REACHED.generated ? [criterionNodeId(criterion), node.id] : [node.id, criterionNodeId(criterion)];
		edges.add({ from, to, kind: EDGE_KIND.ready, label: WHOLE_EDGE[did] });
	}
	return { nodes: [...nodes.values()], edges: edges.values(), direction: "LR" };
}
