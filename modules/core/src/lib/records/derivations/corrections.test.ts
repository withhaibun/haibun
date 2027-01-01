import { describe, expect, it } from "vitest";
import { claimTestCaseOf, claimValuesOf, heldCorrection, outcomeVerdict, recordClaimTestCase } from "./corrections.js";
import { VERDICT } from "../../domains/protocol.js";
import { claimTestCase, EARL_LABEL, EARL_MODE, EARL_OUTCOME } from "../../domains/earl.js";
import { CLAIM_NAMESPACE } from "../../domains/vocabularies.js";
import { referenceTo } from "../domains/unit.js";
import type { TClaimAssertion } from "../domains/correction.js";
import { Access } from "../../domains/access-levels.js";

const TAGGING = "Tagging";
/** A claim whose key is an edge and a field. */
const DECLARED = { claim: { key: ["target", "hasBody"] }, edges: { target: {} } };
const assertion = (over: Partial<TClaimAssertion> & Pick<TClaimAssertion, "assertion" | "generatedAtTime">): TClaimAssertion => ({
	assertedBy: "Principal:did:example:reader",
	mode: EARL_MODE.manual,
	outcome: EARL_OUTCOME.failed,
	accessLevel: Access.confidential,
	...over,
});

describe("a claim's test case", () => {
	it("states each field of the key in its order, an edge as the sorted CURIEs of the records it reaches", () => {
		const vertex = { target: [referenceTo("Note", "n2"), referenceTo("Note", "n1")], hasBody: "Bird" };
		expect(recordClaimTestCase(TAGGING, DECLARED, vertex)).toEqual(claimTestCase(TAGGING, [["Note:n1", "Note:n2"], "Bird"]));
		expect(claimTestCase(TAGGING, [["Note:n1"], "Bird"])).toMatchObject({ label: EARL_LABEL.testCase, id: expect.stringMatching(new RegExp(`^${CLAIM_NAMESPACE}${TAGGING}:`)) });
	});
	it("names one test case for two records of one statement, and another for another statement", () => {
		const first = recordClaimTestCase(TAGGING, DECLARED, { target: [referenceTo("Note", "n1")], hasBody: "Bird", id: "t1" });
		expect(recordClaimTestCase(TAGGING, DECLARED, { target: [referenceTo("Note", "n1")], hasBody: "Bird", id: "t2" })).toEqual(first);
		expect(recordClaimTestCase(TAGGING, DECLARED, { target: [referenceTo("Note", "n1")], hasBody: "Fish", id: "t3" })).not.toEqual(first);
	});
	it("isn't stated by a record that leaves a field of its key out", () => {
		expect(recordClaimTestCase(TAGGING, DECLARED, { target: [], hasBody: "Bird" })).toBeUndefined();
		expect(
			claimTestCaseOf(
				TAGGING,
				DECLARED,
				() => undefined,
				() => [{ label: "Note", id: "n1" }],
			),
		).toBeUndefined();
		expect(
			claimValuesOf(
				DECLARED,
				() => "Bird",
				() => [],
			),
		).toEqual([[], "Bird"]);
	});
});

describe("the correction that holds over a claim", () => {
	const automatic = assertion({ assertion: "a1", generatedAtTime: "2026-12-06T00:03:00.000Z", mode: EARL_MODE.automatic, outcome: EARL_OUTCOME.passed });
	const corrected = assertion({ assertion: "a2", generatedAtTime: "2026-12-06T00:01:00.000Z", info: "the note isn't of a bird" });

	it("is a person's manual correction, over a later automatic assertion", () => {
		expect(heldCorrection([automatic, corrected])).toEqual(corrected);
	});
	it("is the latest manual assertion, so a person's later passed supersedes it, and of two at one time the later id", () => {
		const passed = assertion({ assertion: "a3", generatedAtTime: "2026-12-06T00:02:00.000Z", outcome: EARL_OUTCOME.passed });
		expect(heldCorrection([corrected, passed])).toBeUndefined();
		const again = assertion({ assertion: "a4", generatedAtTime: "2026-12-06T00:02:00.000Z" });
		expect(heldCorrection([corrected, passed, again])).toEqual(again);
	});
	it("leaves the claim as it stands where no correction is read, as where its maker removed it", () => {
		expect(heldCorrection([])).toBeUndefined();
		expect(heldCorrection([automatic])).toBeUndefined();
	});
	it("isn't an automatic failed assertion, which is an assertion of the claim's test case alone, where no manual assertion is read", () => {
		const failed = { ...automatic, outcome: EARL_OUTCOME.failed };
		expect(heldCorrection([failed])).toBeUndefined();
	});
});

describe("the verdict that a test's assertions state an outcome", () => {
	const SET = "AssertionSet:hypothesis";
	const OTHER = "Principal:did:example:other";
	const stored = assertion({ assertion: "a1", generatedAtTime: "2026-12-06T00:01:00.000Z", mode: EARL_MODE.automatic, outcome: EARL_OUTCOME.passed });
	const member = (mode: (typeof EARL_MODE)[keyof typeof EARL_MODE]) =>
		assertion({ assertion: `${SET}#0`, generatedAtTime: "2026-12-06T00:00:00.000Z", mode, outcome: EARL_OUTCOME.failed, assumedIn: SET });

	it("reads an assertor's later assertion over its own earlier one", () => {
		const earlier = assertion({ assertion: "a2", generatedAtTime: "2026-12-06T00:01:00.000Z", outcome: EARL_OUTCOME.failed });
		const later = assertion({ assertion: "a3", generatedAtTime: "2026-12-06T00:02:00.000Z", outcome: EARL_OUTCOME.passed });
		expect(outcomeVerdict([earlier, later], EARL_OUTCOME.passed)).toBe(VERDICT.proved);
		expect(heldCorrection([earlier, later]), "a correction reads the same assertions").toBeUndefined();
	});
	it("reads two assertors that state different outcomes as a contradiction, whichever is later", () => {
		const other = assertion({ assertion: "a2", assertedBy: OTHER, generatedAtTime: "2026-12-06T00:02:00.000Z", mode: EARL_MODE.automatic, outcome: EARL_OUTCOME.failed });
		expect(outcomeVerdict([stored, other], EARL_OUTCOME.passed)).toBe(VERDICT.contradiction);
	});
	it("reads an automatic member against an automatic stored assertion of another outcome as a contradiction, though the member is earlier", () => {
		const automatic = { ...member(EARL_MODE.automatic), assertedBy: stored.assertedBy };
		expect(outcomeVerdict([stored, automatic], EARL_OUTCOME.failed)).toBe(VERDICT.contradiction);
	});
	it("reads a manual member over an automatic stored assertion as the member's outcome", () => {
		expect([outcomeVerdict([stored, member(EARL_MODE.manual)], EARL_OUTCOME.failed), outcomeVerdict([stored, member(EARL_MODE.manual)], EARL_OUTCOME.passed)]).toEqual([
			VERDICT.proved,
			VERDICT.refuted,
		]);
	});
	it("is unknown where no assertion states the test", () => {
		expect(outcomeVerdict([], EARL_OUTCOME.passed)).toBe(VERDICT.unknown);
	});
});
