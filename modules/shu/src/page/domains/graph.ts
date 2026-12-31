/**
 * Renderer-agnostic graph shape.
 *
 * Consumed by view-specific projection functions (chain-lint, affordance paths), which
 * turn it into quads the site's graph presenter draws (`graph-quads.ts`). The shape
 * doesn't carry layout information, laying out is the presenter's job.
 *
 * Each node is a member of at most one group. Groups can nest via `groups[g].parent`.
 * Styling is keyed by `node.kind` and `edge.kind`.
 *
 * Path-aware views (affordance combined-graph) tag each edge with the ids of the paths
 * that include it, in `edge.paths`.
 */

import { TEST_CASE_KIND } from "@haibun/core/lib/domains/earl.js";
import type { TCriterionFacet } from "@haibun/core/lib/domains/goal-resolution.js";
import type { TVerdict } from "@haibun/core/lib/domains/protocol.js";
import type { TLevelStatus } from "@haibun/core/lib/actuality/domains/level-status.js";
import type { TSourceLink } from "@haibun/core/lib/domains/source-link.js";
import type { TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";

/** The built-in kinds that style a node. */
export const NODE_KIND = {
	default: "default",
	step: "step",
	composite: "composite",
	satisfied: "satisfied",
	reachable: "reachable",
	unreachable: "unreachable",
	argument: "argument",
	current: "current",
	field: "field",
	factInstance: "fact-instance",
	resource: "resource",
} as const;

// U-DECISION: a node's kind is its type in the scene and in its filter's chips, so a feature's status and a waypoint's verdict are part of
// the kind, as `feature-<status>` and `waypoint-<verdict>`, and a reader shows and hides each.
/** The kind of a criterion's node, which states its facet and the verdict its assertions or its parts give now. */
export const criterionNodeKind = (facet: TCriterionFacet, verdict: TVerdict): string => `${facet}-${verdict}`;
/** The kind of a waypoint's node, which states the verdict its proof gives now. */
export const waypointNodeKind = (verdict: TVerdict): string => criterionNodeKind(TEST_CASE_KIND.waypoint, verdict);
/** The kind of a feature's node, which states its status as the levels of actuality state it. */
export const featureNodeKind = (status: TLevelStatus): string => `feature-${status}`;

/** The built-in kinds that style an edge. A feature's `uses` edge ends at each waypoint it uses (`prov:used`), and its `establishes`
 *  edge at each waypoint it establishes (`hbn:establishes`). A feature's `informedBy` edge ends at the feature whose run it follows
 *  (`prov:wasInformedBy`), which states why the feature ran. */
export const EDGE_KIND = {
	default: "default",
	ready: "ready",
	blocked: "blocked",
	context: "context",
	reply: "reply",
	uses: "uses",
	establishes: "establishes",
	informedBy: "informedBy",
} as const;

/** A step whose form a node opens, with the arguments the form starts with. */
export type TStepForm = { readonly method: TStepMethod; readonly args?: Record<string, unknown> };
/** What a press on a node opens: the pane an address of the page names, the form of a step, or the source of a declaration. */
export type TNodeLink = { readonly href: string } | TStepForm | { readonly source: TSourceLink };

export type TGraphNode = {
	/** Unique within the graph. */
	id: string;
	/** Displayed on the node. */
	label: string;
	/** What the node states beyond its label, which the graph's quads carry as its description and the scene's hover shows below its essentials. */
	hint?: string;
	/** Semantic marker for styling: one of NODE_KIND, or a data @type. A node that doesn't state one is of NODE_KIND.default (`kindOfNode`). */
	kind?: string;
	/** The group of this node: a key in `groups`. */
	group?: string;
	/** What a press on the node opens. A projection takes it from `NODE_TARGETS` by what the node stands for, so no node leads nowhere. */
	link: TNodeLink;
};

export type TGraphEdge = {
	/** Source node id. */
	from: string;
	/** Target node id. */
	to: string;
	/** Edge label. */
	label?: string;
	/** Semantic marker for styling: one of EDGE_KIND. An edge that doesn't state one is of EDGE_KIND.default (`kindOfEdge`). */
	kind?: string;
	/** Link relation this edge carries (e.g. "attributedTo", "inReplyTo"); drives relation-filter selection. */
	rel?: string;
	/** The ids of the paths that include this edge. Used by path-aware highlighting; absent for non-path graphs. */
	paths?: string[];
	/** Stepper and step that produced this edge (for filtering / click routing on chain-style projections). Absent for synthetic edges (fields, ensures). */
	stepperName?: string;
	stepName?: string;
};

type TGraphGroup = {
	/** Displayed as the group's title. */
	label: string;
	/** Parent group id for nesting. Absent for top-level groups. */
	parent?: string;
	/** Semantic marker for styling. */
	kind?: string;
};

/** The refusal of a node `id` that the graph `where` names doesn't hold. */
export const nodeMissingRefusal = (where: string, id: string): string => `${where} doesn't hold a node "${id}"`;

/** The node `id` names in `graph`, which `where` names. A node the graph doesn't hold is refused. */
export function nodeIn(graph: TGraph | null | undefined, id: string, where: string): TGraphNode {
	const node = graph?.nodes.find((n) => n.id === id);
	if (!node) throw new Error(nodeMissingRefusal(where, id));
	return node;
}

export type TGraph = {
	nodes: TGraphNode[];
	edges: TGraphEdge[];
	/** The flow direction a layered layout reads; `directionOf` reads left to right where a graph doesn't state one. */
	direction?: "LR" | "TB" | "RL" | "BT";
	/** Group metadata keyed by group id (which nodes reference via `node.group`). */
	groups?: Record<string, TGraphGroup>;
};

/** What a layout and the quads of a graph read: a graph without what its nodes lead to. */
export type TGraphShape = Omit<TGraph, "nodes"> & { nodes: Omit<TGraphNode, "link">[] };

/** A node's kind: the kind it states, or NODE_KIND.default where it doesn't state one. */
export const kindOfNode = (node: Pick<TGraphNode, "kind">): string => (node.kind === undefined ? NODE_KIND.default : node.kind);

/** An edge's kind: the kind it states, or EDGE_KIND.default where it doesn't state one. */
export const kindOfEdge = (edge: TGraphEdge): string => (edge.kind === undefined ? EDGE_KIND.default : edge.kind);

/** A graph's flow direction: the direction it states, or left to right where it doesn't state one. */
export const directionOf = (graph: Pick<TGraph, "direction">): NonNullable<TGraph["direction"]> => (graph.direction === undefined ? "LR" : graph.direction);
