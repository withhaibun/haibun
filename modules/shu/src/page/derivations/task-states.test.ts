import { describe, it, expect } from "vitest";
import { TASK_STATE, TASK_UNRESOLVED_FIELD, type TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";
import { REFUSAL_CAUSE, EXCEEDED_BOUND } from "@haibun/core/lib/domains/refusal.js";
import { INVALIDATION_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { LinkRelations, Access } from "@haibun/core/lib/domains/resources.js";
import { refusalSaid } from "@haibun/core/lib/rpc-wire.js";
import { typeCollectionRemedy } from "@haibun/core/lib/domains/references.js";
import { changesTaskStates, holdsTaskStates, taskStatesReads, taskStatesShown, unresolvedOfRow, unresolvedRefusal } from "./task-states.js";

const ABSENT = { persistedAs: "Action", id: "absent" };
/** The cause a read states of the prerequisite the store doesn't hold. */
const UNHELD = { cause: REFUSAL_CAUSE.unheld, ref: ABSENT };
const A1 = { persistedAs: "Action", id: "a1", states: [TASK_STATE.blocked], prerequisites: [], waitsFor: [], unresolved: [UNHELD] };
const READ: TTaskStatesRead = { tasks: [A1] };
const REFUSED: TTaskStatesRead = {
	refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: "10001", held: "10000" },
	remedy: typeCollectionRemedy("Action"),
};
const quad = (namedGraph: string) => ({ accessLevel: Access.private, subject: "x", predicate: "p", object: "o", namedGraph, timestamp: 0 });
const PERSISTED = {
	Claim: { edges: { hadPlan: { term: "prov:hadPlan", rel: LinkRelations.HAD_PLAN.rel, targets: ["Action"], open: false } } },
	Superseder: { edges: { replaces: { term: "dcterms:replaces", rel: LinkRelations.REPLACES.rel, targets: ["Action"], open: false } } },
	Note: { edges: {} },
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
	it("lists a prerequisite that several tasks state once, as the refusal that names it with the remedy that opens its type's records", () => {
		const read: TTaskStatesRead = {
			tasks: [
				{ persistedAs: "Action", id: "a1", states: [TASK_STATE.blocked], prerequisites: [], waitsFor: [], unresolved: [UNHELD] },
				{ persistedAs: "Action", id: "a2", states: [TASK_STATE.blocked], prerequisites: [], waitsFor: [], unresolved: [UNHELD] },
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
		expect(unresolvedRefusal(UNHELD)).toEqual({ refused: UNHELD, remedy: typeCollectionRemedy("Action"), error: refusalSaid(UNHELD, typeCollectionRemedy("Action")) });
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
	it("holds for a quad of a type whose records the read states, of a type reaching one through hadPlan or replaces, of an invalidation or of an assertion", () => {
		for (const graph of ["Action", "Claim", "Superseder", INVALIDATION_LABEL, EARL_LABEL.assertion]) expect(changesTaskStates(READ, [quad(graph)], PERSISTED), graph).toBe(true);
	});
	it("doesn't hold for another type, for a refused read or for one that didn't take place", () => {
		expect(changesTaskStates(READ, [quad("Note")], PERSISTED)).toBe(false);
		expect(changesTaskStates(REFUSED, [quad("Action")], PERSISTED)).toBe(false);
		expect(changesTaskStates(undefined, [quad("Action")], PERSISTED)).toBe(false);
	});
	it("doesn't hold for a type whose records state actionStatus without being tasks, as actuality's step records, nor for a read without a task", () => {
		const steps: TTaskStatesRead = { tasks: [{ persistedAs: "SeqPath", id: "s1", states: [], prerequisites: [], waitsFor: [], unresolved: [] }] };
		for (const graph of ["SeqPath", INVALIDATION_LABEL, EARL_LABEL.assertion]) expect(changesTaskStates(steps, [quad(graph)], PERSISTED), graph).toBe(false);
		expect(
			changesTaskStates(
				{
					tasks: [
						{ persistedAs: "SeqPath", id: "s1", states: [], prerequisites: [], waitsFor: [], unresolved: [] },
						{ persistedAs: "Action", id: "a1", states: [TASK_STATE.blocked], prerequisites: [], waitsFor: [], unresolved: [] },
					],
				},
				[quad("SeqPath")],
				PERSISTED,
			),
		).toBe(false);
	});
});

describe("the Index's derived column", () => {
	it("is read for a type that declares a property beneath actionStatus, and not for another", () => {
		expect(holdsTaskStates({ properties: { actionStatus: { term: "schema:actionStatus", rel: LinkRelations.ACTION_STATUS.rel } } })).toBe(true);
		expect(holdsTaskStates({ properties: { name: { term: "as:name", rel: LinkRelations.NAME.rel } } })).toBe(false);
	});
	it("is read again on a change to the type, a type reaching it through hadPlan or replaces, an invalidation or an assertion", () => {
		expect([...taskStatesReads("Action", PERSISTED)]).toEqual(["Action", INVALIDATION_LABEL, EARL_LABEL.assertion, "Claim", "Superseder"]);
	});
});
