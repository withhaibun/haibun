/** The input of a structured layout, from what the scene draws and the reader's choices. A graph over a layout's declared bound is refused, with the field to change as its remedy. */
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { refusalError } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { linkEndId, type FGLink, type FGNode } from "../domains/graph-types.js";
import type { TElkDirection, TElkLayoutInput } from "../domains/layout.js";
import { elkOptionsOf, SPACING_SCALE, type TLayoutChoice } from "../domains/layout-options.js";
import type { ISceneMode } from "../ports.js";
import { groupKeyOf, type GroupKeyMode } from "./grouping.js";
import { chipTextHeight, labelHalfWidth } from "./layout-forces.js";
import { linkKey } from "./model-hash.js";

/** The issue of a view whose layout places fewer nodes or edges than the graph holds. */
export const LAYOUT_OVER_BOUND = "layout-over-bound";
/** The issue of grouping a graph with more nodes than the layout places in groups. */
export const GROUPED_OVER_BOUND = "grouped-over-bound";

export type TElkRead = { choice: TLayoutChoice; grouped: boolean; groupBy: GroupKeyMode; rootId?: string };

/** The input the ELK layout of `mode` takes for `nodes` and the edges `links` draws, or undefined where the mode places its nodes another way. */
export function elkInput(mode: ISceneMode, nodes: readonly FGNode[], links: readonly FGLink[], { choice, grouped, groupBy, rootId }: TElkRead): TElkLayoutInput | undefined {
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
	const options = elkOptionsOf(mode.options, choice);
	const direction = (options["elk.direction"] as TElkDirection | undefined) ?? spec.direction;
	return {
		kind: "elk",
		algorithm,
		...(direction === undefined ? {} : { direction }),
		spacing: SPACING_SCALE[choice.spacing],
		options,
		// The box of a node holds the text its mark draws.
		nodes: nodes.map((n) => ({
			id: n.id,
			w: 2 * labelHalfWidth(mode.markOf(n).label, n.isCluster),
			h: 2 * chipTextHeight(n),
			...(compound ? { group: groupKeyOf(n, groupBy) } : {}),
		})),
		edges: links.map((l) => {
			const [source, target] = [linkEndId(l.source), linkEndId(l.target)];
			return { id: linkKey({ source, target, predicate: l.predicate }), source, target };
		}),
		...(rootId === undefined ? {} : { rootId }),
	};
}
