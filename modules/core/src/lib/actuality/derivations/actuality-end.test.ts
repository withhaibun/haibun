/**
 * A scenario's digest as it ends: its declared lines and the verdicts of the waypoints it reached, so the same verdicts give one
 * digest in any order, a changed verdict changes it, and an ensure outside the scenario isn't read.
 */
import { describe, expect, it } from "vitest";
import { SCENARIO_START, VERDICT, type TStepResult } from "../../domains/protocol.js";
import { READING, type TFeatureStep } from "../../steps/domains/stepper.js";
import { TEST_STEP } from "../../test/test-step.js";
import { DECLARED_LINES, sha256, WAYPOINT_VERDICTS, waypointVerdictsDigest } from "../../domains/digest.js";
import { reachedWaypoints, scenarioEndDigest } from "./actuality-end.js";

const SCENARIO = [0, 1, 2];
/** The heading of a scenario. */
const HEADING: TFeatureStep = {
	source: { path: "/a.feature" },
	in: 'Scenario: "a"',
	seqPath: [1],
	action: { actionName: SCENARIO_START, stepperName: "Haibun", step: { description: TEST_STEP, gwta: "Scenario: {scenario}", action: () => Promise.resolve({ ok: true }) } },
	statements: new Map(),
};
/** The result of an ensure under `seqPath`: a passing one with its verdict, or a failing one with why. */
const ensured = (line: string, seqPath: number[], verdict: (typeof VERDICT)[keyof typeof VERDICT]): TStepResult => {
	const at = { name: READING.ensure, in: line, seqPath };
	return verdict === VERDICT.proved ? { ...at, ok: true, verdict } : { ...at, ok: false, verdict, errorMessage: "the proof didn't hold" };
};

describe("the waypoints a scenario reached", () => {
	it("are each ensure under the scenario's path, by its line and its verdict", () => {
		const results = [
			ensured("ensure the store is ready", [...SCENARIO, 1], VERDICT.proved),
			ensured("ensure the mail is indexed", [...SCENARIO, 2], VERDICT.unknown),
			ensured("ensure elsewhere", [0, 1, 3, 1], VERDICT.proved),
			{ ...ensured("note one", [...SCENARIO, 3], VERDICT.proved), name: "note" },
		];
		expect(reachedWaypoints(results, SCENARIO)).toEqual([
			{ key: "ensure the store is ready", verdict: VERDICT.proved },
			{ key: "ensure the mail is indexed", verdict: VERDICT.unknown },
		]);
	});
});

describe("the digest of the waypoints' verdicts", () => {
	const store = { key: "ensure the store is ready", verdict: VERDICT.proved };
	const mail = { key: "ensure the mail is indexed", verdict: VERDICT.proved };

	it("is the same for the same verdicts in any order, and differs where a verdict changes", () => {
		expect(waypointVerdictsDigest([store, mail])).toBe(waypointVerdictsDigest([mail, store]));
		expect(waypointVerdictsDigest([store, { ...mail, verdict: VERDICT.unknown }])).not.toBe(waypointVerdictsDigest([store, mail]));
	});

	it("stands beside the digest of the scenario's lines as the scenario ends, each of the lines as their records state them", () => {
		expect(scenarioEndDigest([HEADING], 0, (line) => `${line} recorded`, [store])).toEqual({
			[DECLARED_LINES]: sha256(`${HEADING.in} recorded`),
			[WAYPOINT_VERDICTS]: waypointVerdictsDigest([{ ...store, key: `${store.key} recorded` }]),
		});
	});
});
