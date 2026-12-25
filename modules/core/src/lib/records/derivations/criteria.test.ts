/** The criteria of a unification: a test case states the call its latest verdict was stated by, whatever its kind. */
import { describe, expect, it } from "vitest";
import { EARL_LABEL, TEST_CASE_KIND, watchedTestCase } from "../../domains/earl.js";
import { recordCriterionAddress } from "../../domains/goal-resolution.js";
import { STANDING_QUERY_LABEL } from "../domains/invalidation.js";
import { VERDICT } from "../../domains/protocol.js";
import { stepMethodName } from "../../steps/domains/step-method.js";
import { criteriaOf } from "./criteria.js";

const ATTEST = { method: stepMethodName("Doors", "attest"), line: "attest the door" };
const READ = { method: stepMethodName("Doors", "isHung"), line: "the door is hung" };
const quorum = { persistedAs: EARL_LABEL.testCase, id: "urn:quorum" };

describe("criteriaOf", () => {
	it("states the call that stated each test case's latest verdict, by the record of the step", () => {
		const standingQuery = { persistedAs: STANDING_QUERY_LABEL, id: "q1" };
		const watched = [{ standingQuery, name: "the door", evaluatedBy: "1.2", verdict: VERDICT.proved }];
		const tests = [{ ...quorum, name: "the quorum", kind: TEST_CASE_KIND.quorum, verdict: VERDICT.proved, stale: false, latest: { generatedBy: "1.1", invalidation: null } }];
		const calls = new Map([
			["1.1", ATTEST],
			["1.2", READ],
		]);
		const criteria = criteriaOf({ waypoints: [], watched, features: [], calls }, { requirements: [], tests });
		expect(criteria.map(({ address, generatedBy, statedBy }) => ({ address, generatedBy, statedBy }))).toEqual([
			{ address: recordCriterionAddress(watchedTestCase("q1")), generatedBy: "1.2", statedBy: READ },
			{ address: recordCriterionAddress(quorum), generatedBy: "1.1", statedBy: ATTEST },
		]);
	});

	it("states no call where the caller doesn't read the step's record", () => {
		const tests = [{ ...quorum, name: "the quorum", kind: TEST_CASE_KIND.quorum, verdict: VERDICT.proved, stale: false }];
		expect(criteriaOf({ waypoints: [], watched: [], features: [], calls: new Map() }, { requirements: [], tests })[0]).not.toHaveProperty("statedBy");
	});
});
