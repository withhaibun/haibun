/**
 * Which features run and in what order: an establisher before a user, a cycle in its listed order, and a run of stale features with
 * the features that establish the waypoints they use, transitively, leaving an independent current feature unrun.
 */
import { describe, expect, it } from "vitest";
import { orderFeatures, selectStale } from "./feature-selection.js";

const node = (path: string, uses: string[] = [], establishes: string[] = []) => ({ path, uses, establishes });

describe("the order of a config's features", () => {
	it("puts a feature after each feature that establishes a waypoint it uses, and keeps the listed order otherwise", () => {
		expect(orderFeatures([node("user", ["Mail"]), node("free"), node("maker", [], ["Mail"])])).toEqual(["free", "maker", "user"]);
	});

	it("keeps a feature that uses its own waypoint in place, and features in a cycle in their listed order after the rest", () => {
		expect(orderFeatures([node("a", ["B"], ["A"]), node("b", ["A"], ["B"]), node("self", ["S"], ["S"])])).toEqual(["self", "a", "b"]);
	});
});

describe("the stale features a run selects", () => {
	it("adds each establisher of a waypoint a selected feature uses, transitively, in order, and leaves an independent feature", () => {
		const nodes = [node("user", ["Indexed"]), node("indexer", ["Mail"], ["Indexed"]), node("mailer", [], ["Mail"]), node("free")];
		expect(selectStale(nodes, new Set(["user"]))).toEqual(["mailer", "indexer", "user"]);
		expect(selectStale(nodes, new Set(["free"]))).toEqual(["free"]);
		expect(selectStale(nodes, new Set())).toEqual([]);
	});
});
