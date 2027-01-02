import { describe, expect, it } from "vitest";
import { elkInput } from "./elk-input.js";
import { sceneModes } from "../components/scene-mode.js";
import { initialLayoutChoice } from "../domains/layout-options.js";
import { VIEW_TYPES } from "../domains/views.js";
import type { FGLink, FGNode } from "../domains/graph-types.js";

const modes = sceneModes({ intervals: () => undefined, drawnSummary: () => ({ records: [], effort: { ms: 0, records: [] } }) }, { nodes: () => [], edges: () => [] });
const structured = VIEW_TYPES.filter((view) => modes[view].elkLayout !== undefined);
const COUNT = 5_000;
const nodes = Array.from({ length: COUNT }, (_, i) => ({ id: `n${i}`, name: "n", type: "T" }) as FGNode);
const links: FGLink[] = nodes.map(({ id }) => ({ source: "n0", target: id, predicate: "next" }));

describe("the input of a structured layout", () => {
	it.each(structured.flatMap((view) => [false, true].map((grouped) => ({ view, grouped }))))(
		"gives the $view layout every node and edge that the graph holds, grouped: $grouped",
		({ view, grouped }) => {
			const input = elkInput(modes[view], nodes, links, { choice: initialLayoutChoice(), grouped, groupBy: "type", targetFirst: () => false });
			expect([input?.nodes.length, input?.edges.length]).toEqual([COUNT, COUNT]);
		},
	);
});
