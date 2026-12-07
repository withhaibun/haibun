/**
 * The hypothesis a badge's discussion offers: the member that states an assertion's other outcome, the set that holds it, the set a
 * branch of a conversation runs under, and the call that proves a step under a set.
 */
import { describe, expect, it } from "vitest";
import { ASSUMING_MODE, AssertionSetSchema, EARL_ASSERTION_EDGE, EARL_LABEL, EARL_MODE, EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { ASSUMING_PLACEHOLDER } from "@haibun/core/lib/domains/capability-context.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { anIndividual, aType } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { EDGE_DIRECTION, type TQuadEdge } from "@haibun/core/lib/quad-types.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { ASSUMING_PARAM, RPC_METHOD } from "../../domains/elements.js";
import { assertionAddress, assumedSetOfTurn, assumingLink, memberOtherwise, otherOutcome, setOtherwise } from "./assume-otherwise.js";

const AT = "2026-12-07T00:00:00.000Z";
const CORRECTION = { assertion: "a-1", outcome: EARL_OUTCOME.failed, accessLevel: Access.private };
const SUBJECT = "Tagging:t-1";
const TEST = "urn:haibun:claim:Tagging:abc";
/** A record at an edge's end, and the reader of its id. */
const readAs = (label: string, id: string) => ({ "@type": label, id });
const idOf = (record: Record<string, unknown>): string | undefined => (typeof record.id === "string" ? record.id : undefined);
/** The edges an assertion's read states: its subject and its test case, and an edge that reaches it. */
const EDGES: TQuadEdge[] = [
	{ type: EARL_ASSERTION_EDGE.subject, direction: EDGE_DIRECTION.out, target: readAs(EARL_LABEL.testSubject, SUBJECT) },
	{ type: EARL_ASSERTION_EDGE.test, direction: EDGE_DIRECTION.out, target: readAs(EARL_LABEL.testCase, TEST) },
	{ type: EARL_ASSERTION_EDGE.test, direction: EDGE_DIRECTION.in, target: readAs("Note", "n-1") },
];
const SET = { persistedAs: EARL_LABEL.assertionSet, id: "set-1" };

describe("the member that states an assertion's other outcome", () => {
	it("states passed in place of failed and failed in place of passed, and none in place of an outcome that states no verdict", () => {
		expect(otherOutcome(EARL_OUTCOME.failed)).toBe(EARL_OUTCOME.passed);
		expect(otherOutcome(EARL_OUTCOME.passed)).toBe(EARL_OUTCOME.failed);
		expect([EARL_OUTCOME.cantTell, EARL_OUTCOME.inapplicable, EARL_OUTCOME.untested].map(otherOutcome)).toEqual([undefined, undefined, undefined]);
	});

	it("names the subject and the test case the assertion's own edges reach, with the other outcome", () => {
		expect(memberOtherwise(CORRECTION, EDGES, idOf)).toEqual({
			member: { subject: SUBJECT, test: TEST, outcome: EARL_OUTCOME.passed, info: "passed assumed in place of the failed assertion a-1" },
		});
		expect(assertionAddress(CORRECTION)).toEqual({ persistedAs: EARL_LABEL.assertion, id: "a-1" });
	});

	it("states what an assertion lacks: an outcome that has another, its subject, or its test case, or the id of the record an edge reaches", () => {
		expect(
			memberOtherwise(CORRECTION, EDGES, () => undefined),
			"a record that doesn't state its id",
		).toEqual({ lacks: EARL_ASSERTION_EDGE.subject });
		expect(memberOtherwise({ ...CORRECTION, outcome: EARL_OUTCOME.cantTell }, EDGES, idOf)).toEqual({ lacks: "outcome" });
		expect(memberOtherwise(CORRECTION, EDGES.slice(1), idOf)).toEqual({ lacks: EARL_ASSERTION_EDGE.subject });
		const withoutTest = EDGES.filter(({ type, direction }) => type !== EARL_ASSERTION_EDGE.test || direction === EDGE_DIRECTION.in);
		expect(memberOtherwise(CORRECTION, withoutTest, idOf), "an edge that reaches the assertion isn't its test case").toEqual({ lacks: EARL_ASSERTION_EDGE.test });
	});
});

describe("the set that states an assertion's other outcome", () => {
	it("holds the one member in place of the stored assertions, at the assertion's level, under a name the assertion and the outcome derive", () => {
		const stated = memberOtherwise(CORRECTION, EDGES, idOf);
		if (!("member" in stated)) throw new Error("the assertion states its member");
		const data = setOtherwise(CORRECTION, stated.member, AT);
		expect(data).toEqual({ name: "passed in place of a-1", mode: ASSUMING_MODE.inPlaceOf, members: [stated.member], accessLevel: Access.private, generatedAtTime: AT });
		expect(setOtherwise(CORRECTION, stated.member, "2026-12-08T00:00:00.000Z").name, "a hypothesis stated again names the one set").toBe(data.name);
		expect(AssertionSetSchema.parse({ ...data, id: "set-1", testMode: EARL_MODE.manual }), "the store states the set's id and its members' mode").toMatchObject(data);
	});
});

describe("the set a branch of a conversation runs under", () => {
	const turns = [
		{ askId: "q-1", bundle: [anIndividual("Email", "e-1")] },
		{ askId: "q-2", inReplyTo: "q-1", bundle: [anIndividual("Tagging", "t-1"), anIndividual(SET.persistedAs, SET.id)] },
		{ askId: "q-3", inReplyTo: "q-2", bundle: [aType(EARL_LABEL.assertionSet)] },
		{ askId: "q-4", inReplyTo: "q-1", bundle: [] },
		{ askId: null, inReplyTo: "q-3", bundle: [] },
	];

	it("is the set a turn's question names, or the nearest turn it replies to does, and none on a branch that names none", () => {
		expect(assumedSetOfTurn(turns, "q-2")).toEqual(SET);
		expect(assumedSetOfTurn(turns, "q-3"), "a turn that replies within the branch, and names the type alone").toEqual(SET);
		expect(assumedSetOfTurn(turns, "q-4"), "a sibling branch").toBeUndefined();
		expect(assumedSetOfTurn(turns, "q-1")).toBeUndefined();
		expect(assumedSetOfTurn(turns, "q-9"), "a turn the conversation doesn't hold").toBeUndefined();
	});

	it("ends where the replies name a turn twice", () => {
		const looped = [
			{ askId: "q-1", inReplyTo: "q-2", bundle: [] },
			{ askId: "q-2", inReplyTo: "q-1", bundle: [] },
		];
		expect(assumedSetOfTurn(looped, "q-1")).toBeUndefined();
	});
});

describe("the call that proves a step under a set", () => {
	it("reads through the assuming combinator, with the set and the step's call as its statements", () => {
		expect(assumingLink(SET, "LogicStepper-individualIsA", { address: { persistedAs: "Tagging", id: "t-1" } })).toEqual({
			method: RPC_METHOD.ASSUMING,
			params: { set: SET, statements: { method: "LogicStepper-individualIsA", params: { address: { persistedAs: "Tagging", id: "t-1" } } } },
			summary: undefined,
			asks: "read",
		});
	});

	it("names the combinator's method and its parameters as core declares them", () => {
		expect(RPC_METHOD.ASSUMING).toBe(stepMethodName(new Haibun(), "assuming"));
		expect(ASSUMING_PARAM).toEqual(ASSUMING_PLACEHOLDER);
	});
});
