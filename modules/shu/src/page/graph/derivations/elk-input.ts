/** The input of a structured layout, from what the scene draws and the reader's choices. A graph over a layout's declared bound is refused, with the field to change as its remedy. */
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { refusalError } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { linkEndId, type FGLink, type FGNode } from "../domains/graph-types.js";
import type { TElkLayoutInput } from "../domains/layout.js";
import { elkOptionsOf, SPACING_SCALE, type TLayoutChoice } from "../domains/layout-options.js";
import type { ISceneMode } from "../ports.js";
import { groupKeyOf, type GroupKeyMode } from "./grouping.js";
import { chipHalfHeight, chipText, labelHalfWidth } from "./layout-forces.js";
import { linkKey } from "./model-hash.js";

/** The issue of a view whose layout places fewer nodes or edges than the graph holds. */
export const LAYOUT_OVER_BOUND = "layout-over-bound";
/** The issue of grouping a graph with more nodes than the layout places in groups. */
export const GROUPED_OVER_BOUND = "grouped-over-bound";

export type TElkRead = { choice: TLayoutChoice; grouped: boolean; groupBy: GroupKeyMode; rootId?: string; targetFirst: (predicate: string) => boolean };

/** The input the ELK layout of `mode` takes for `nodes` and the edges `links` draws, or undefined where the mode places its nodes another way. */
export function elkInput(
	mode: ISceneMode,
	nodes: readonly FGNode[],
	links: readonly FGLink[],
	{ choice, grouped, groupBy, rootId, targetFirst }: TElkRead,
): TElkLayoutInput | undefined {
	const spec = mode.elkLayout;
	if (spec === undefined) return undefined;
	const { algorithm, maxNodes, maxEdges } = spec;
	if (nodes.length > maxNodes || links.length > maxEdges)
		throw refusalError(
			fieldRefusal("viewType", LAYOUT_OVER_BOUND),
			`the ${algorithm} layout places at most ${maxNodes} nodes and ${maxEdges} edges, and the graph has ${nodes.length} and ${links.length}`,
		);
	const compound = grouped && spec.compound;
	const maxGrouped = spec.maxGroupedNodes ?? maxNodes;
	if (compound && nodes.length > maxGrouped)
		throw refusalError(fieldRefusal("grouped", GROUPED_OVER_BOUND), `the ${algorithm} layout places at most ${maxGrouped} nodes in groups, and the graph has ${nodes.length}`);
	return {
		kind: "elk",
		algorithm,
		...(spec.direction === undefined ? {} : { direction: spec.direction }),
		spacing: SPACING_SCALE[choice.spacing],
		options: elkOptionsOf(mode.options, choice),
		// The box of a node holds the text its mark draws.
		nodes: nodes.map((n) => {
			const text = chipText(mode.markOf(n).label, n.note);
			return { id: n.id, w: 2 * labelHalfWidth(text, n.isCluster), h: 2 * chipHalfHeight(text, n.isCluster), ...(compound ? { group: groupKeyOf(n, groupBy) } : {}) };
		}),
		edges: links.map((l) => {
			const [source, target] = [linkEndId(l.source), linkEndId(l.target)];
			return { id: linkKey({ source, target, predicate: l.predicate }), source, target, targetFirst: targetFirst(l.predicate) };
		}),
		...(rootId === undefined ? {} : { rootId }),
	};
}
