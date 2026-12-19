import { describe, expect, it } from "vitest";
import { CAUSE, type TCause } from "../../actuality/domains/feature-trace.js";
import { EARL_ASSERTION_EDGE, EARL_OUTCOME } from "../../domains/earl.js";
import { WAYPOINT_NAMESPACE } from "../../domains/vocabularies.js";
import { EARL_LABEL } from "../../domains/earl.js";
import { referenceTo } from "../domains/unit.js";
import { assertionResultMissingRefusal, causeInfo, suiteRunsOf } from "./suite-runs.js";

const A = "file:///suite/a/config.json";
const B = "file:///suite/b/config.json";
const WAYPOINT = `${WAYPOINT_NAMESPACE}Opened`;
const CHANGED: TCause = { kind: CAUSE.source, of: "src/a.ts", was: "1", now: "2", age: 10 };
const SKIPPED: TCause = { kind: CAUSE.unchanged, age: 10 };

const assertion = (id: string, config: string, test: string) => ({
	id,
	generatedAtTime: "t",
	[EARL_ASSERTION_EDGE.subject]: referenceTo(EARL_LABEL.testSubject, config),
	[EARL_ASSERTION_EDGE.test]: referenceTo(EARL_LABEL.testCase, test),
	[EARL_ASSERTION_EDGE.result]: referenceTo(EARL_LABEL.testResult, `${id} result`),
});

describe("suiteRunsOf", () => {
	const assertions = [assertion("1", A, `${A}#/f.feature`), assertion("2", B, `${B}#/f.feature`), assertion("3", A, WAYPOINT), assertion("4", "claim:x", `${A}#/f.feature`)];
	const results = new Map<string, Record<string, unknown>>([
		["1 result", { outcome: EARL_OUTCOME.passed, info: causeInfo(CHANGED) }],
		["2 result", { outcome: EARL_OUTCOME.untested, info: causeInfo(SKIPPED) }],
		["3 result", { outcome: EARL_OUTCOME.failed }],
		["4 result", { outcome: EARL_OUTCOME.passed }],
	]);
	const names = new Map([
		[`${A}#/f.feature`, "f"],
		[`${B}#/f.feature`, "f"],
		[WAYPOINT, "Opened"],
	]);

	it("states each config's features with the cause of their run or skip, and its waypoints, and leaves out a subject that isn't a config", () => {
		expect(suiteRunsOf([A, B], assertions, results, names)).toEqual({
			configs: [A, B],
			features: [
				{ config: A, path: "/f.feature", name: "f", outcome: EARL_OUTCOME.passed, at: "t", cause: CHANGED },
				{ config: B, path: "/f.feature", name: "f", outcome: EARL_OUTCOME.untested, at: "t", cause: SKIPPED },
			],
			waypoints: [{ config: A, waypoint: "Opened", outcome: EARL_OUTCOME.failed, at: "t" }],
		});
	});

	it("states a null cause for a feature whose result states none, and throws for a result that isn't held", () => {
		expect(suiteRunsOf([A], [assertions[0] ?? {}], new Map([["1 result", { outcome: EARL_OUTCOME.passed }]]), names).features[0]?.cause).toBeNull();
		expect(() => suiteRunsOf([A], [assertions[0] ?? {}], new Map(), names)).toThrow(assertionResultMissingRefusal("1"));
	});
});
