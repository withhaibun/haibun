import { describe, expect, it } from "vitest";
import { CAUSE, type TCause } from "../../actuality/domains/feature-trace.js";
import { EARL_ASSERTION_EDGE, EARL_OUTCOME } from "../../domains/earl.js";
import { WAYPOINT_NAMESPACE } from "../../domains/vocabularies.js";
import { EARL_LABEL } from "../../domains/earl.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { referenceTo } from "../domains/unit.js";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { assertionResultMissingRefusal, causeInfo, latestFeatures, suiteRunsOf } from "./suite-runs.js";
import { featureOfTestId, featureTestId, notFeatureTestIdSaid } from "../domains/suite.js";

const A = "suite/a/config.json";
const B = "suite/b/config.json";
const WAYPOINT = `${WAYPOINT_NAMESPACE}Opened`;
const CHANGED: TCause = { kind: CAUSE.source, of: "src/a.ts", was: "1", now: "2", age: 10 };
const SKIPPED: TCause = { kind: CAUSE.unchanged, age: 10 };

const assertion = (id: string, config: string, test: string) => ({
	id,
	generatedAtTime: "t",
	[EARL_ASSERTION_EDGE.subject]: referenceTo(EARL_LABEL.testSubject, config),
	[EARL_ASSERTION_EDGE.test]: referenceTo(EARL_LABEL.testCase, test),
	[EARL_ASSERTION_EDGE.result]: referenceTo(EARL_LABEL.testResult, `${id} result`),
	[EARL_ASSERTION_EDGE.wasStatedBy]: referenceTo(SEQ_PATH_LABEL, `${id} step`),
});

describe("suiteRunsOf", () => {
	const assertions = [assertion("1", A, `${A}#/f.feature#f`), assertion("2", B, `${B}#/f.feature#f`), assertion("3", A, WAYPOINT), assertion("4", "claim:x", `${A}#/f.feature#f`)];
	const results = new Map<string, Record<string, unknown>>([
		["1 result", { outcome: EARL_OUTCOME.passed, info: causeInfo(CHANGED) }],
		["2 result", { outcome: EARL_OUTCOME.untested, info: causeInfo(SKIPPED) }],
		["3 result", { outcome: EARL_OUTCOME.failed }],
		["4 result", { outcome: EARL_OUTCOME.passed }],
	]);
	const SOURCE = "suite/a/f.feature";
	const names = new Map<string, { name: string; sourcePath?: string }>([
		[`${A}#/f.feature#f`, { name: "f", sourcePath: SOURCE }],
		[`${B}#/f.feature#f`, { name: "f" }],
		[WAYPOINT, { name: "Opened" }],
	]);

	it("states each config's features with the cause of their run or skip, and its waypoints, and leaves out a subject that isn't a config", () => {
		expect(suiteRunsOf([A, B], assertions, results, names)).toEqual({
			configs: [A, B],
			features: [
				{ config: A, path: "/f.feature", name: "f", sourcePath: SOURCE, outcome: EARL_OUTCOME.passed, at: "t", generatedBy: "1 step", cause: CHANGED },
				{ config: B, path: "/f.feature", name: "f", outcome: EARL_OUTCOME.untested, at: "t", generatedBy: "2 step", cause: SKIPPED },
			],
			waypoints: [{ config: A, waypoint: "Opened", outcome: EARL_OUTCOME.failed, at: "t" }],
		});
	});

	it("states a feature without the step of its assertion where the caller doesn't read that step's record, whose edge the read leaves out", () => {
		const { [EARL_ASSERTION_EDGE.wasStatedBy]: _unread, ...stepless } = assertion("1", A, `${A}#/f.feature#f`);
		expect(suiteRunsOf([A], [stepless], results, names).features).toEqual([
			{ config: A, path: "/f.feature", name: "f", sourcePath: SOURCE, outcome: EARL_OUTCOME.passed, at: "t", cause: CHANGED },
		]);
	});

	it("states a null cause for a feature whose result states none, and throws for a result that isn't held", () => {
		expect(suiteRunsOf([A], [assertions[0] ?? {}], new Map([["1 result", { outcome: EARL_OUTCOME.passed }]]), names).features[0]?.cause).toBeNull();
		expect(() => suiteRunsOf([A], [assertions[0] ?? {}], new Map(), names)).toThrow(assertionResultMissingRefusal("1"));
	});
});

describe("latestFeatures", () => {
	const run = (config: string, path: string, at: string, outcome: (typeof EARL_OUTCOME)[keyof typeof EARL_OUTCOME]) => ({
		config,
		path,
		name: path,
		outcome,
		at,
		generatedBy: `${path} ${at}`,
		cause: null,
	});
	it("states each config's feature once, as its latest assertion states it", () => {
		const latest = latestFeatures([
			run(A, "/f", "2", EARL_OUTCOME.failed),
			run(A, "/f", "3", EARL_OUTCOME.passed),
			run(A, "/f", "1", EARL_OUTCOME.failed),
			run(B, "/f", "1", EARL_OUTCOME.untested),
		]);
		expect(latest).toEqual([run(A, "/f", "3", EARL_OUTCOME.passed), run(B, "/f", "1", EARL_OUTCOME.untested)]);
	});
});

describe("featureOfTestId", () => {
	it.each([
		{ config: A, path: "/features/a.feature.ts", name: "a" },
		{ config: A, path: "/features/a.feature.ts", name: "50% of #1, stated twice" },
	])("returns the config, the path and the name a feature's test case id states: $name", (feature) => {
		expect(featureOfTestId(featureTestId(feature))).toEqual(feature);
	});
	it("throws for an id that names a file and none of its features", () => {
		expect(() => featureOfTestId(`${A}#/features/a.feature.ts`)).toThrow(notFeatureTestIdSaid(`${A}#/features/a.feature.ts`));
	});
	it("throws for an id that names no feature", () => {
		expect(() => featureOfTestId("waypoint")).toThrow(
			expect.objectContaining({
				refused: { cause: REFUSAL_CAUSE.invalid, field: "id", issue: notFeatureTestIdSaid("waypoint") },
				remedy: typeCollectionRemedy(EARL_LABEL.testCase),
			}),
		);
	});
});
