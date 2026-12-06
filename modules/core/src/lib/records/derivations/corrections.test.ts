import { describe, expect, it } from "vitest";
import { claimTestCaseOf, claimValuesOf, heldCorrection, recordClaimTestCase } from "./corrections.js";
import { claimTestCase, EARL_LABEL, EARL_MODE, EARL_OUTCOME } from "../../domains/earl.js";
import { CLAIM_NAMESPACE } from "../../domains/vocabularies.js";
import { referenceTo } from "../domains/unit.js";
import type { TClaimAssertion } from "../domains/correction.js";

const TAGGING = "Tagging";
/** A claim whose key is an edge and a field. */
const DECLARED = { claim: { key: ["target", "hasBody"] }, edges: { target: {} } };
const assertion = (over: Partial<TClaimAssertion> & Pick<TClaimAssertion, "assertion" | "generatedAtTime">): TClaimAssertion => ({
	assertedBy: "Principal:did:example:reader",
	mode: EARL_MODE.manual,
	outcome: EARL_OUTCOME.failed,
	accessLevel: "private",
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
	it("is an automatic correction where no manual assertion is read", () => {
		const failed = { ...automatic, outcome: EARL_OUTCOME.failed };
		expect(heldCorrection([failed])).toEqual(failed);
	});
});
