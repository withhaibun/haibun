/** The input of a structured layout, from what the scene draws and the reader's choices. */
// C-DECISION: a layout is given a graph of any size. It is computed in a worker, its wait is stated, and the reader ends it by choosing another view, so a count of nodes refuses nothing.
import { linkEndId, type FGLink, type FGNode } from "../domains/graph-types.js";
import type { TElkLayoutInput } from "../domains/layout.js";
import { elkOptionsOf, SPACING_SCALE, type TLayoutChoice } from "../domains/layout-options.js";
import type { ISceneMode } from "../ports.js";
import { groupKeyOf, type GroupKeyMode } from "./grouping.js";
import { chipHalfHeight, chipText, labelHalfWidth } from "./layout-forces.js";
import { linkKey } from "./model-hash.js";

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
	const compound = grouped && spec.compound;
	return {
		kind: "elk",
		algorithm: spec.algorithm,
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
