import { describe, expect, it } from "vitest";
import { SEARCH_LINK_PREDICATE, SEARCH_NODE_ID, SEARCH_NODE_TYPE, searchNodeOf } from "./search-node.js";
import type { FGNode } from "../domains/graph-types.js";

const record = (id: string, x: number): FGNode => ({ id, name: `Node ${id}`, type: "Person", x, y: 0, z: 100 });
const MAP = new Map<string, FGNode>([record("trail-a", 0), record("trail-b", 40), record("dock-c", 900)].map((n) => [n.id, n]));
const settling = (id: string): FGNode => ({ id, name: `Node ${id}`, type: "Person" });

describe("the node a search draws", () => {
	it("states the search's words as one node, standing among the nodes it found and linked to each", () => {
		const found = searchNodeOf("trail map", ["trail-a", "trail-b"], MAP);
		expect(found?.node).toEqual({ id: SEARCH_NODE_ID, type: SEARCH_NODE_TYPE, name: "trail map", x: 20, y: 0, z: 100 });
		expect(found?.links).toEqual([
			{ source: SEARCH_NODE_ID, target: "trail-a", predicate: SEARCH_LINK_PREDICATE },
			{ source: SEARCH_NODE_ID, target: "trail-b", predicate: SEARCH_LINK_PREDICATE },
		]);
	});

	it("links the nodes it found, and none the search left out", () => {
		expect(searchNodeOf("dock", ["dock-c"], MAP)?.links.map((l) => l.target)).toEqual(["dock-c"]);
	});

	it("takes the found nodes that have a place, where others are still settling", () => {
		const found = searchNodeOf("trail map", ["trail-a", "trail-b"], new Map([...MAP, ["trail-b", settling("trail-b")]]));
		expect(found?.links.map((l) => l.target)).toEqual(["trail-a"]);
		expect(found?.node.x).toBe(0);
	});

	it("draws no node where no found node has a place yet", () => {
		const fresh = new Map<string, FGNode>([
			["trail-a", settling("trail-a")],
			["trail-b", settling("trail-b")],
		]);
		expect(searchNodeOf("trail map", ["trail-a", "trail-b"], fresh)).toBeUndefined();
	});
});
