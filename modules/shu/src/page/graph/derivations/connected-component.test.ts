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
});
