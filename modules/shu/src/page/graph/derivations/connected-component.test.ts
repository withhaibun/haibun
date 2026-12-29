import { describe, expect, it } from "vitest";
import { connectedComponentOf } from "./connected-component.js";

describe("connectedComponentOf", () => {
	it("returns only the root node when it has no incident edges", () => {
		expect([...connectedComponentOf("solo", [])]).toEqual(["solo"]);
	});

	it("follows directed edges in both directions and handles cycles without looping", () => {
		const edges = [
			{ source: "a", target: "b" },
			{ source: "c", target: "b" },
			{ source: "c", target: "a" },
			{ source: "d", target: "e" },
		];
		expect([...connectedComponentOf("b", edges)].sort()).toEqual(["a", "b", "c"]);
		expect([...connectedComponentOf("d", edges)].sort()).toEqual(["d", "e"]);
	});

	it("respects maxHops limits for 0, 1, 2, and Infinity", () => {
		const chain = [
			{ source: "a", target: "b" },
			{ source: "b", target: "c" },
			{ source: "c", target: "d" },
			{ source: "d", target: "e" },
		];
		expect([...connectedComponentOf("a", chain, 0)].sort()).toEqual(["a"]);
		expect([...connectedComponentOf("a", chain, 1)].sort()).toEqual(["a", "b"]);
		expect([...connectedComponentOf("a", chain, 2)].sort()).toEqual(["a", "b", "c"]);
		expect([...connectedComponentOf("a", chain, Number.POSITIVE_INFINITY)].sort()).toEqual(["a", "b", "c", "d", "e"]);
	});
});
