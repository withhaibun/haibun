import { describe, it, expect } from "vitest";
import { TASK_STATE, TASK_UNRESOLVED_FIELD, type TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";
import { REFUSAL_CAUSE, EXCEEDED_BOUND } from "@haibun/core/lib/domains/refusal.js";
import { INVALIDATION_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { levelPath, SEQ_PATH_FIELD, stepRecordOf } from "@haibun/core/lib/seq-path.js";
import { SEQ_PATH_LABEL, LinkRelations, Access } from "@haibun/core/lib/domains/resources.js";
import { refusalSaid } from "@haibun/core/lib/rpc-wire.js";
import { typeCollectionRemedy } from "@haibun/core/lib/domains/references.js";
import { changesTaskStates, taskStatesReads, taskStatesShown, unresolvedOfRow, withTestEdges } from "./task-states.js";

const ABSENT = { persistedAs: "Action", id: "absent" };
/** The cause a read states of the prerequisite the store doesn't hold. */
const UNHELD = { cause: REFUSAL_CAUSE.unheld, ref: ABSENT };
const A1 = { persistedAs: "Action", id: "a1", states: [TASK_STATE.blocked], prerequisites: [], waitsFor: [], unresolved: [UNHELD], tests: [] };
const READ: TTaskStatesRead = { tasks: [A1] };
const REFUSED: TTaskStatesRead = {
	refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: "10001", held: "10000" },
	remedy: typeCollectionRemedy("Action"),
};
const quad = (namedGraph: string) => ({ accessLevel: Access.confidential, subject: "x", predicate: "p", object: "o", namedGraph, timestamp: 0 });
const PERSISTED = {
	SeqPath: { edges: {}, instrumentation: true },
	Claim: { instrumentation: false, edges: { hadPlan: { term: "prov:hadPlan", rel: LinkRelations.HAD_PLAN.rel, targets: ["Action"], open: false } } },
	Superseder: { instrumentation: false, edges: { replaces: { term: "dcterms:replaces", rel: LinkRelations.REPLACES.rel, targets: ["Action"], open: false } } },
	Note: { edges: {}, instrumentation: false },
};

describe("taskStatesShown", () => {
	it("states the values the read states of each record by its id", () => {
		expect(taskStatesShown(READ)).toEqual({
			statesOf: new Map([["a1", A1]]),
			unresolved: [{ ...ABSENT, cause: UNHELD, requiredBy: [{ persistedAs: "Action", id: "a1" }] }],
			refusal: undefined,
		});
	});
	it("shows a refused read as the page's refusal, with its typed cause and remedy and their text", () => {
		if (!("refused" in REFUSED)) throw new Error("the refused read states a refusal");
		const { statesOf, refusal } = taskStatesShown(REFUSED);
		expect(statesOf.size).toBe(0);
		expect(refusal).toEqual({ refused: REFUSED.refused, remedy: REFUSED.remedy, error: refusalSaid(REFUSED.refused, REFUSED.remedy) });
	});
	it("lists a prerequisite that several tasks state once, with its cause and the tasks that state it", () => {
		const read: TTaskStatesRead = {
			tasks: [
				{ persistedAs: "Action", id: "a1", states: [TASK_STATE.blocked], prerequisites: [], waitsFor: [], unresolved: [UNHELD], tests: [] },
				{ persistedAs: "Action", id: "a2", states: [TASK_STATE.blocked], prerequisites: [], waitsFor: [], unresolved: [UNHELD], tests: [] },
			],
		};
		expect(taskStatesShown(read).unresolved).toEqual([
			{
				...ABSENT,
				cause: UNHELD,
				requiredBy: [
					{ persistedAs: "Action", id: "a1" },
					{ persistedAs: "Action", id: "a2" },
				],
			},
		]);
	});
	it("reads the prerequisites a row of a page carries, and none for a row whose read doesn't state them", () => {
		expect(unresolvedOfRow({ [TASK_UNRESOLVED_FIELD]: [UNHELD] })).toEqual([UNHELD]);
		expect(unresolvedOfRow({ id: "a1" })).toEqual([]);
	});
	it("states nothing for a read that didn't take place", () => {
		expect(taskStatesShown(undefined)).toEqual({ statesOf: new Map(), unresolved: [], refusal: undefined });
	});
});

describe("changesTaskStates", () => {
	it("holds at a feature's end where the read states a record a later step of that feature may write, and not at a step's end or where no feature runs", () => {
		const awaiting = (featureRuns: boolean): TTaskStatesRead => ({
			tasks: [{ ...A1, unresolved: [{ ...UNHELD, definedBy: { record: { persistedAs: "File", id: "lanes.md" }, held: false, featureRuns } }] }],
		});
		const ended = (path: number[]) => ({ ...quad(SEQ_PATH_LABEL), subject: stepRecordOf({ key: "1", featureNum: 1 }, path), predicate: SEQ_PATH_FIELD.endedAtTime });
		expect(changesTaskStates(awaiting(true), [ended(levelPath(0, 1, 0))], PERSISTED)).toBe(true);
		expect(changesTaskStates(awaiting(true), [ended([0, 1, 0, 2])], PERSISTED), "a step's end").toBe(false);
		expect(changesTaskStates(awaiting(true), [ended(levelPath(0, 1, 1))], PERSISTED), "a scenario's end").toBe(false);
		expect(changesTaskStates(awaiting(false), [ended(levelPath(0, 1, 0))], PERSISTED), "a record no step will write").toBe(false);
	});
	it("holds for a quad of a type whose records the read states, of a type reaching one through hadPlan or replaces, of an invalidation or of an assertion", () => {
		for (const graph of ["Action", "Claim", "Superseder", INVALIDATION_LABEL, EARL_LABEL.assertion]) expect(changesTaskStates(READ, [quad(graph)], PERSISTED), graph).toBe(true);
	});
	it("doesn't hold for another type, for a refused read or for one that didn't take place", () => {
		expect(changesTaskStates(READ, [quad("Note")], PERSISTED)).toBe(false);
		expect(changesTaskStates(REFUSED, [quad("Action")], PERSISTED)).toBe(false);
		expect(changesTaskStates(undefined, [quad("Action")], PERSISTED)).toBe(false);
	});
	it("doesn't hold for a type whose records state actionStatus without being tasks, as actuality's step records, nor for a read without a task", () => {
		const steps: TTaskStatesRead = { tasks: [{ persistedAs: "SeqPath", id: "s1", states: [], prerequisites: [], waitsFor: [], unresolved: [], tests: [] }] };
		for (const graph of ["SeqPath", INVALIDATION_LABEL, EARL_LABEL.assertion]) expect(changesTaskStates(steps, [quad(graph)], PERSISTED), graph).toBe(false);
		expect(
			changesTaskStates(
				{
					tasks: [
						{ persistedAs: "SeqPath", id: "s1", states: [], prerequisites: [], waitsFor: [], unresolved: [], tests: [] },
						{ persistedAs: "Action", id: "a1", states: [TASK_STATE.blocked], prerequisites: [], waitsFor: [], unresolved: [], tests: [] },
					],
				},
				[quad("SeqPath")],
				PERSISTED,
			),
		).toBe(false);
	});
});

describe("a record that holds no state, as a test case or a completed task whose test no assertion states a verdict of", () => {
	it.each([EARL_LABEL.testCase, "Action"])("changes with the first assertion: %s", (persistedAs) => {
		const read: TTaskStatesRead = { tasks: [{ persistedAs, id: "t1", states: [], prerequisites: [], waitsFor: [], unresolved: [], tests: [] }] };
		expect(changesTaskStates(read, [quad(EARL_LABEL.assertion)], PERSISTED)).toBe(true);
		expect(changesTaskStates(read, [quad("Note")], PERSISTED)).toBe(false);
	});
});

describe("the Index's derived column", () => {
	it("is read again on a change to the type, a type reaching it through hadPlan or replaces, an invalidation or an assertion", () => {
		expect([...taskStatesReads(["Action"], PERSISTED)]).toEqual(["Action", INVALIDATION_LABEL, EARL_LABEL.assertion, "Claim", "Superseder"]);
	});
});

describe("withTestEdges", () => {
	const TEST = { persistedAs: EARL_LABEL.testCase, id: "config.json#/features/release.feature#Release" };
	const named = (subject: string, namedGraph: string) => ({ accessLevel: Access.unrestricted, subject, predicate: "name", object: subject, namedGraph, timestamp: 7 });
	const [row, other, testCase] = [named("a1", "Action"), named("a2", "Action"), named(TEST.id, TEST.persistedAs)];
	const edge = {
		accessLevel: Access.unrestricted,
		subject: "a1",
		predicate: LinkRelations.CONFORMS_TO.rel,
		object: TEST.id,
		objectType: TEST.persistedAs,
		namedGraph: "Action",
		timestamp: 7,
	};
	const reads = (tests: (typeof TEST)[]): TTaskStatesRead => ({ tasks: [{ ...A1, tests }] });

	it("links a record to each test its read states it conforms to, at the record's own level and time", () => {
		expect(withTestEdges([row, other, testCase], reads([TEST]))).toEqual([row, other, testCase, edge]);
	});
	it("states an edge the record stores once", () => {
		expect(withTestEdges([row, testCase, edge], reads([TEST]))).toEqual([row, testCase, edge]);
	});
	it("adds no edge for a record the graph doesn't hold, without a test, or without a read of task states", () => {
		const quads = [other, testCase];
		expect(withTestEdges(quads, reads([TEST]))).toEqual(quads);
		expect(withTestEdges([row], reads([]))).toEqual([row]);
		expect(withTestEdges([row], REFUSED)).toEqual([row]);
		expect(withTestEdges([row], undefined)).toEqual([row]);
	});
});
