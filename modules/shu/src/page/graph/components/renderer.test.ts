/**
 * What the renderers of a graph pass to their medium: a composite passes each call to every medium, and the graph library is given a new node
 * factory for each rebuild. A drawn graph is described by its counts.
 */
import { describe, expect, it, vi } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { compositeRenderer, graphSummary, threeRenderer } from "./renderer.js";
import type { FGNode } from "../domains/graph-types.js";

const NODE: FGNode = { id: "a", name: "a", type: "Note", x: 1, y: 2, z: 3 };

describe("the renderers of a graph", () => {
	it("gives the graph library a new node factory for each rebuild, since the library runs a factory it holds once for each node", () => {
		const given: Array<(n: FGNode) => unknown> = [];
		const graph = { graphData: () => undefined, width: () => ({ height: () => undefined }), nodeThreeObject: (fn: (n: FGNode) => unknown) => given.push(fn) };
		const renderer = threeRenderer(graph, ({ id }) => id);
		renderer.rebuildNodes();
		renderer.rebuildNodes();
		expect(given).toHaveLength(2);
		expect(given[0]).not.toBe(given[1]);
		expect(itemAt(given, 1)(NODE), "it calls the scene's own factory").toBe(NODE.id);
	});

	it("passes each call of a composite to every medium", () => {
		const media = [0, 1].map(() => ({ size: vi.fn(), draw: vi.fn(), rebuildNodes: vi.fn() }));
		const drawn = { nodes: [NODE], links: [] };
		const composite = compositeRenderer(...media);
		composite.size(800, 600);
		composite.draw(drawn);
		composite.rebuildNodes();
		for (const medium of media) expect([medium.size.mock.calls, medium.draw.mock.calls, medium.rebuildNodes.mock.calls]).toEqual([[[800, 600]], [[drawn]], [[]]]);
	});

	it("describes a drawn graph in one sentence with the count of each type", () => {
		expect(graphSummary({ nodes: [NODE], links: [] })).toBe("1 nodes (1 Note) and 0 links");
		expect(graphSummary({ nodes: [], links: [] })).toBe("0 nodes and 0 links");
	});
});
