import { describe, expect, it } from "vitest";
import type { TCriterion } from "@haibun/core/lib/domains/goal-resolution.js";
import { EARL_LABEL, TEST_CASE_KIND } from "@haibun/core/lib/domains/earl.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { criterionNodeKind } from "../domains/graph.js";
import { decidingWays, type TCriterionRun } from "./criterion-runs.js";
import { CRITERION_EDGE, criterionNodeId, projectCriterionPath } from "./project-criterion-path.js";
import { paneHref } from "./pane-kinds.js";
import { entryHref, nodeLinks } from "./project-domain-chain.js";
import { pathNodeIds } from "./project-goal-paths.js";

const STEP_TYPE = "SeqPath";
const ASSERTED_BY = "1790000000000-1.1.2";
const RUN = stepMethodName("Runner", "runTest");
const links = nodeLinks(new Set(), { typeOf: (domain) => domain, stepShownAs: () => STEP_TYPE });

const criterion = (address: string, stated: Partial<TCriterion>): TCriterion => ({
	address,
	class: "TestCase",
	kind: TEST_CASE_KIND.feature,
	name: address,
	verdict: VERDICT.unknown,
	stale: false,
	tests: [],
	targets: [],
	parts: [],
	wholes: [],
	...stated,
});
const TESTED = { persistedAs: EARL_LABEL.testCase, id: "opens" };
const door = criterion("Action:door", { class: "TestRequirement", kind: undefined, tests: ["TestCase:opens"], parts: ["Action:hinge"], generatedBy: ASSERTED_BY });
const opens = criterion("TestCase:opens", { record: TESTED, verdict: VERDICT.proved });
const hinge = criterion("Action:hinge", { class: "TestRequirement", kind: undefined });
const listed = new Map([door, opens, hinge].map((one) => [one.address, one]));
const run: TCriterionRun = { said: { text: "Run its tests" }, method: RUN, args: { where: "tests" }, judges: [opens.address] };

describe("projectCriterionPath", () => {
	const graph = projectCriterionPath(door, listed, [run], links);

	it("draws what a criterion's verdict is reached by, each with its relation, and the step that gives a test's verdict", () => {
		expect(graph.edges.map(({ from, to, label }) => [from, label, to])).toEqual([
			[criterionNodeId(hinge.address), CRITERION_EDGE.part, criterionNodeId(door.address)],
			[criterionNodeId(opens.address), CRITERION_EDGE.test, criterionNodeId(door.address)],
			[`fact:${ASSERTED_BY}`, CRITERION_EDGE.evidence, criterionNodeId(door.address)],
			["run:0", CRITERION_EDGE.run, criterionNodeId(opens.address)],
		]);
		expect(graph.nodes.find(({ id }) => id === criterionNodeId(opens.address))?.kind).toBe(criterionNodeKind(TEST_CASE_KIND.feature, VERDICT.proved));
		expect(new Set(pathNodeIds(graph, 0)), "a path runs from its step through the test to the criterion").toEqual(
			new Set(["run:0", criterionNodeId(opens.address), criterionNodeId(door.address)]),
		);
	});

	it("links each node: a criterion to its column, the evidence to its step's record, and a step to its form with its arguments", () => {
		expect(Object.fromEntries(graph.nodes.map(({ id, link }) => [id, link]))).toEqual({
			[criterionNodeId(door.address)]: { href: entryHref(door.address) },
			[criterionNodeId(hinge.address)]: { href: entryHref(hinge.address) },
			[criterionNodeId(opens.address)]: { href: entryHref(opens.address) },
			[`fact:${ASSERTED_BY}`]: { href: paneHref({ paneType: "entity", persistedAs: STEP_TYPE, id: ASSERTED_BY }) },
			"run:0": { method: RUN, args: run.args },
		});
	});

	it("runs a path to a requirement its parts decide through each part to the requirement, and ends in a cycle of parts", () => {
		const frame = criterion("Action:frame", { class: "TestRequirement", kind: undefined, parts: [door.address] });
		const looped = { ...hinge, parts: [frame.address] };
		const all = new Map([frame, door, opens, looped].map((one) => [one.address, one]));
		expect([...decidingWays(frame, all)]).toEqual([[opens.address, [opens.address, door.address, frame.address]]]);
		expect(new Set(pathNodeIds(projectCriterionPath(frame, all, [run], links), 0))).toEqual(
			new Set(["run:0", ...[opens, door, frame].map(({ address }) => criterionNodeId(address))]),
		);
	});

	it("draws a criterion that nothing reaches alone", () => {
		const { nodes, edges } = projectCriterionPath(hinge, listed, [], links);
		expect([nodes.map(({ id }) => id), edges]).toEqual([[criterionNodeId(hinge.address)], []]);
	});
});
