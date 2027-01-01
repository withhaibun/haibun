import { runSubjectOf } from "../domains/run-subject.js";
import { describe, expect, it } from "vitest";
import { EARL_OUTCOME, TEST_CASE_KIND, TEST_SUBJECT_KIND } from "@haibun/core/lib/domains/earl.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { LifecycleEvent, STATUS, VERDICT, type TStepEvent, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import { READING } from "@haibun/core/lib/steps/domains/stepper.js";
import { WAYFARE_STEPPER } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { ACTUALITY_ASSERTOR, featureAssertions, OUTCOME_OF_FEATURE_END, waypointAssertions, withStepEvent, type TApplying, type TWaypointReached } from "./run-assertions.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

const SOURCE = "suite/tests/config.json";
const SUBJECT = runSubjectOf(SOURCE, "tests/config.json", TEST_SUBJECT_KIND.config);

/** A step's event at `id`, of the stepper and action `called`, as a run emits it: its start, or its end with `verdict`. */
function stepEvent(id: string, line: string, called: { stepperName: string; actionName: string }, end?: { verdict: TVerdict; error?: string }): TStepEvent {
	const at = { id, timestamp: 1, kind: "lifecycle", type: "step", in: line, ...called };
	const parsed = LifecycleEvent.parse(
		end === undefined
			? { ...at, stage: "start", status: STATUS.running }
			: { ...at, stage: "end", status: end.verdict === VERDICT.proved ? STATUS.completed : STATUS.failed, ...end },
	);
	if (parsed.type !== "step") throw new Error("a step's event parses as a step's");
	return parsed;
}
const APPLY = { stepperName: WAYFARE_STEPPER, actionName: READING.apply };
const IS = { stepperName: "VariablesStepper", actionName: "is" };
const SET = { stepperName: "VariablesStepper", actionName: "set" };

/** Reads `events` in order from no open lines, and returns the open lines after them and each waypoint they reached. */
function read(events: TStepEvent[]): { applying: TApplying; reached: TWaypointReached[] } {
	let applying: TApplying = new Map();
	const reached: TWaypointReached[] = [];
	for (const event of events) {
		const next = withStepEvent(applying, event);
		applying = next.applying;
		if (next.reached !== undefined) reached.push(next.reached);
	}
	return { applying, reached };
}

describe("the test subject of a run", () => {
	it("is the file by its source, where a package that states its repository holds it, and else by its path outside a package", () => {
		expect(SUBJECT).toEqual({ id: SOURCE, kind: TEST_SUBJECT_KIND.config, sourcePath: SOURCE });
		expect(runSubjectOf(undefined, "one%20two/e2e.json", TEST_SUBJECT_KIND.suite)).toEqual({ id: "one%20two/e2e.json", kind: TEST_SUBJECT_KIND.suite });
	});
});

describe("the waypoints a run's lines reached", () => {
	it("are each line that applies a waypoint's rule, with the lines beneath it as they ran and its verdict, and nothing stays open", () => {
		const { applying, reached } = read([
			stepEvent("0.1.1.2", "Runs are counted", APPLY),
			stepEvent("0.1.1.2.1", 'variable runs is "1"', IS),
			stepEvent("0.1.1.2.1", 'variable runs is "1"', IS, { verdict: VERDICT.refuted }),
			stepEvent("0.1.1.2.2", "given runs as runs + 1", SET, { verdict: VERDICT.proved }),
			stepEvent("0.1.1.2.3", 'variable runs is "1"', IS, { verdict: VERDICT.proved }),
			stepEvent("0.1.1.2", "Runs are counted", APPLY, { verdict: VERDICT.proved }),
			stepEvent("0.1.1.3", "given other as 1", SET, { verdict: VERDICT.proved }),
		]);
		expect(reached).toEqual([
			{
				seqPath: "0.1.1.2",
				outcome: "Runs are counted",
				verdict: VERDICT.proved,
				lines: [
					{ in: 'variable runs is "1"', verdict: VERDICT.refuted },
					{ in: "given runs as runs + 1", verdict: VERDICT.proved },
					{ in: 'variable runs is "1"', verdict: VERDICT.proved },
				],
			},
		]);
		expect(applying.size).toBe(0);
	});

	it("keep a waypoint reached in another's proof as a line of that proof, and state why an unknown one didn't hold", () => {
		const { reached } = read([
			stepEvent("0.1.1.1", "Supper is served", APPLY),
			stepEvent("0.1.1.1.1", "Supper is cooked", APPLY),
			stepEvent("0.1.1.1.1.1", 'variable cooked is "yes"', IS, { verdict: VERDICT.unknown, error: "cooked isn't set" }),
			stepEvent("0.1.1.1.1", "Supper is cooked", APPLY, { verdict: VERDICT.unknown, error: "the proof is unknown" }),
			stepEvent("0.1.1.1", "Supper is served", APPLY, { verdict: VERDICT.unknown, error: "the proof is unknown" }),
		]);
		expect(reached.map(({ outcome, verdict, error }) => ({ outcome, verdict, error }))).toEqual([
			{ outcome: "Supper is cooked", verdict: VERDICT.unknown, error: "the proof is unknown" },
			{ outcome: "Supper is served", verdict: VERDICT.unknown, error: "the proof is unknown" },
		]);
		expect(reached[1]?.lines, "the inner waypoint is a line of the outer one's proof").toEqual([{ in: "Supper is cooked", verdict: VERDICT.unknown }]);
	});
});

describe("a supervised run's assertions", () => {
	it("state how each feature ended against the feature in its config, made by the feature's level record", () => {
		const assertions = featureAssertions(
			SUBJECT,
			{ record: "17-1.0", path: "/features/a.feature", name: "/features/a", status: STATUS.untested },
			Access.unrestricted,
			Access.unrestricted,
		);
		expect(assertions).toEqual({
			accessLevel: Access.unrestricted,
			assertor: ACTUALITY_ASSERTOR,
			subject: SUBJECT,
			step: "17-1.0",
			results: [
				{
					test: { id: "suite/tests/config.json#/features/a.feature#%2Ffeatures%2Fa", name: "/features/a", kind: TEST_CASE_KIND.feature, accessLevel: Access.unrestricted },
					result: { outcome: EARL_OUTCOME.untested },
				},
			],
		});
		expect(Object.values(OUTCOME_OF_FEATURE_END)).toEqual([EARL_OUTCOME.passed, EARL_OUTCOME.failed, EARL_OUTCOME.untested, EARL_OUTCOME.cantTell]);
	});

	it("state the source of the feature's file on the feature's test case, where the feature's end states it", () => {
		const ended = { record: "17-1.0", path: "/features/a.feature", name: "/features/a", status: STATUS.completed, sourcePath: "suite/tests/features/a.feature" };
		expect(featureAssertions(SUBJECT, ended, Access.unrestricted, Access.unrestricted).results[0]?.test).toEqual({
			id: "suite/tests/config.json#/features/a.feature#%2Ffeatures%2Fa",
			name: "/features/a",
			kind: TEST_CASE_KIND.feature,
			sourcePath: "suite/tests/features/a.feature",
			accessLevel: Access.unrestricted,
		});
	});

	it("state a waypoint's verdict as its EARL outcome, with why it didn't hold and each line beneath it marked with its verdict", () => {
		const reached: TWaypointReached = {
			seqPath: "0.1.1.2",
			outcome: "Supper is served",
			verdict: VERDICT.contradiction,
			error: "the proof holds and is refuted",
			lines: [
				{ in: "Supper is cooked", verdict: VERDICT.proved },
				{ in: "not that variable served exists", verdict: VERDICT.refuted },
			],
		};
		const { step, results } = waypointAssertions(SUBJECT, reached, "17-1.0.1.1.2", Access.unrestricted, Access.unrestricted);
		expect(step).toBe("17-1.0.1.1.2");
		expect(results).toEqual([
			{
				test: { id: "urn:haibun:waypoint:Supper%20is%20served", name: "Supper is served", kind: TEST_CASE_KIND.waypoint, accessLevel: Access.unrestricted },
				result: {
					outcome: EARL_OUTCOME.cantTell,
					info: `the proof holds and is refuted\n${SYMBOLS.proved.glyph} Supper is cooked\n${SYMBOLS.refuted.glyph} not that variable served exists`,
				},
				used: [],
			},
		]);
		expect(waypointAssertions(SUBJECT, { ...reached, verdict: VERDICT.unknown }, "r", Access.unrestricted, Access.unrestricted).results[0]?.result.outcome).toBe(
			EARL_OUTCOME.cantTell,
		);
		expect(waypointAssertions(SUBJECT, { ...reached, verdict: VERDICT.refuted }, "r", Access.unrestricted, Access.unrestricted).results[0]?.result.outcome).toBe(
			EARL_OUTCOME.failed,
		);
	});
});
