/** The stages of a wait as a graph: each is drawn once, under the latest earlier stage that it waited for. */
import { describe, expect, it } from "vitest";
import { STAGE_STATUS, type TStage } from "../domains/stage.js";
import { inTurn, stageTree, type TStageNode } from "./stages.js";

const stage = (what: string, ...after: string[]): TStage => ({ what, status: STAGE_STATUS.running, after });
const drawn = (nodes: readonly TStageNode[]): unknown[] => nodes.map(({ stage: { what }, then }) => (then.length === 0 ? what : [what, drawn(then)]));

describe("the stages of a wait", () => {
	it.each<[string, TStage[], unknown[]]>([
		["none", [], []],
		["reads made at once", [stage("a"), stage("b")], ["a", "b"]],
		["a read that waited for one of two", [stage("a"), stage("b"), stage("c", "a")], [["a", ["c"]], "b"]],
		["a step called twice, by the later call", [stage("a"), stage("a"), stage("b", "a")], ["a", ["a", ["b"]]]],
		["a stage that waited for one that isn't drawn", [stage("a", "gone")], ["a"]],
		["calls in turn", inTurn([stage("a"), stage("b"), stage("c")]), [["a", [["b", ["c"]]]]]],
	])("draw %s", (_, stages, tree) => {
		expect(drawn(stageTree(stages))).toEqual(tree);
	});
});
