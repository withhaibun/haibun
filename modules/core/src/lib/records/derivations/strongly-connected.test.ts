import { describe, expect, it } from "vitest";
import { stronglyConnected } from "./strongly-connected.js";

const graph = (edges: Record<string, string[]>) => (node: string) => edges[node] ?? [];
const sorted = (components: string[][]) => components.map((component) => [...component].sort());

describe("the strongly connected components of a graph", () => {
	it("holds a cycle as one component, a node off a cycle as its own, and each component after those it reaches", () => {
		const edges = { a: ["b"], b: ["c"], c: ["b", "d"], d: [] };
		const components = sorted(stronglyConnected(["a", "b", "c", "d"], graph(edges)));
		expect(components).toEqual([["d"], ["b", "c"], ["a"]]);
	});

	it("leaves out a successor outside the nodes", () => {
		expect(stronglyConnected(["a"], graph({ a: ["gone"] }))).toEqual([["a"]]);
	});

	it("walks a chain longer than the call stack holds", () => {
		const length = 200_000;
		const nodes = Array.from({ length }, (_, at) => `n${at}`);
		const components = stronglyConnected(nodes, (node) => {
			const at = Number(node.slice(1));
			return at + 1 < length ? [`n${at + 1}`] : [];
		});
		expect(components).toHaveLength(length);
		expect(components[0]).toEqual([`n${length - 1}`]);
	});
});
