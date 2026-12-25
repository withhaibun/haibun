import { describe, expect, it } from "vitest";
import { FEATURE_START, OK, SCENARIO_START } from "../../domains/protocol.js";
import type { TFeatureStep } from "../../steps/domains/stepper.js";
import { lastLinePlace, linePlaces, SCENARIO_STARTS } from "./line-places.js";

/** A resolved line of `actionName`, written as `line`, at `seq` among its scenario's lines, with the options it states. */
const lineOf = (actionName: string, line: string, seq: number, options: string[] = []): TFeatureStep => ({
	in: line,
	seqPath: [seq],
	action: { stepperName: "Haibun", actionName, step: { exact: line, description: line, action: () => Promise.resolve(OK) }, options },
	statements: new Map(),
});

const FEATURE = [
	lineOf(FEATURE_START, "Feature: lines", 1),
	lineOf("set", "given a as 1", 2),
	lineOf(SCENARIO_START, "Scenario: first", 0),
	lineOf("set", "given b as 2", 1),
	lineOf(SCENARIO_START, "Pending scenario: a later step", 0, ["Pending"]),
	lineOf(SCENARIO_START, "Scenario: second", 0),
	lineOf("set", "given c as 3", 1),
	lineOf(FEATURE_START, "Feature: a background's feature", 2),
	lineOf("set", "given d as 4", 3),
];

describe("the place of each of a feature's lines", () => {
	it("numbers each scenario once, a pending scenario and a feature heading after a scenario included, and states the lines that start one", () => {
		expect(linePlaces(FEATURE)).toEqual([
			{ scenario: 0 },
			{ scenario: 0 },
			{ scenario: 1, starts: SCENARIO_STARTS.running },
			{ scenario: 1 },
			{ scenario: 2, starts: SCENARIO_STARTS.pending },
			{ scenario: 3, starts: SCENARIO_STARTS.running },
			{ scenario: 3 },
			{ scenario: 4, starts: SCENARIO_STARTS.running },
			{ scenario: 4 },
		]);
	});

	it("places the feature's last line by its scenario and its place among the scenario's lines, which no other line of the feature shares", () => {
		expect(lastLinePlace({ path: "/f.feature", base: "", name: "lines", featureSteps: FEATURE })).toEqual([4, 3]);
		expect(lastLinePlace({ path: "/f.feature", base: "", name: "lines", featureSteps: [] })).toBeUndefined();
	});
});
