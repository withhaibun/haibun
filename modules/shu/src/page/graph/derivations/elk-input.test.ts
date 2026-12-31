import { describe, expect, it } from "vitest";
import { elkInput, GROUPED_OVER_BOUND, LAYOUT_OVER_BOUND } from "./elk-input.js";
import { sceneModes } from "../components/scene-mode.js";
import { initialLayoutChoice } from "../domains/layout-options.js";
import { VIEW, VIEW_TYPES } from "../domains/views.js";
import type { FGLink, FGNode } from "../domains/graph-types.js";

const modes = sceneModes({ intervals: () => undefined, drawnSummary: () => ({ records: [], effort: { ms: 0, records: [] } }) }, { nodes: () => [], edges: () => [] });
const bounded = VIEW_TYPES.filter((view) => modes[view].elkLayout !== undefined);
const nodesOf = (n: number): FGNode[] => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, name: "n", type: "T" }) as FGNode);
const linksOf = (n: number): FGLink[] => Array.from({ length: n }, () => ({ source: "n0", target: "n1", predicate: "next" }));
const refusedAt =
	(view: (typeof bounded)[number], nodes: number, links: number, grouped = false) =>
	() =>
		elkInput(modes[view], nodesOf(nodes), linksOf(links), { choice: initialLayoutChoice(), grouped, groupBy: "type", targetFirst: () => false });
const refusal = (field: string, issue: string) => expect.objectContaining({ refused: expect.objectContaining({ field, issue }) });

describe("the input of a structured layout", () => {
	it.each(bounded)("refuses a graph over the bound of the %s layout, with the view to change as its remedy", (view) => {
		const { maxNodes, maxEdges } = modes[view].elkLayout as { maxNodes: number; maxEdges: number };
		expect(refusedAt(view, maxNodes + 1, 0)).toThrow(refusal("viewType", LAYOUT_OVER_BOUND));
		expect(refusedAt(view, 2, maxEdges + 1)).toThrow(refusal("viewType", LAYOUT_OVER_BOUND));
		expect(refusedAt(view, maxNodes, maxEdges)).not.toThrow();
	});

	it("refuses to group more nodes than the layout places in groups", () => {
		const most = modes[VIEW.td].elkLayout?.maxGroupedNodes as number;
		expect(refusedAt(VIEW.td, most + 1, 0, true)).toThrow(refusal("grouped", GROUPED_OVER_BOUND));
		expect(refusedAt(VIEW.td, most + 1, 0, false)).not.toThrow();
	});
});
