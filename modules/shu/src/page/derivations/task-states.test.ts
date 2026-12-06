import { describe, it, expect } from "vitest";
import { TASK_STATE, type TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";
import { REFUSAL_CAUSE, EXCEEDED_BOUND } from "@haibun/core/lib/domains/refusal.js";
import { INVALIDATION_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { LinkRelations, Access } from "@haibun/core/lib/domains/resources.js";
import { refusalSaid } from "@haibun/core/lib/rpc-wire.js";
import { typeCollectionRemedy } from "@haibun/core/lib/domains/typed-links.js";
import { changesTaskStates, holdsTaskStates, taskStatesReads, taskStatesShown } from "./task-states.js";

const READ: TTaskStatesRead = { tasks: [{ persistedAs: "Action", id: "a1", states: [TASK_STATE.blocked] }] };
const REFUSED: TTaskStatesRead = {
	refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: "10001", held: "10000" },
	remedy: typeCollectionRemedy("Action"),
};
const quad = (namedGraph: string) => ({ accessLevel: Access.private, subject: "x", predicate: "p", object: "o", namedGraph, timestamp: 0 });

describe("taskStatesShown", () => {
	it("states each record's states by its id", () => {
		expect(taskStatesShown(READ)).toEqual({ statesOf: new Map([["a1", [TASK_STATE.blocked]]]), refusal: undefined });
	});
	it("shows a refused read as the page's refusal, with its typed cause and remedy and their text", () => {
		if (!("refused" in REFUSED)) throw new Error("the refused read states a refusal");
		const { statesOf, refusal } = taskStatesShown(REFUSED);
		expect(statesOf.size).toBe(0);
		expect(refusal).toEqual({ refused: REFUSED.refused, remedy: REFUSED.remedy, error: refusalSaid(REFUSED.refused, REFUSED.remedy) });
	});
	it("states nothing for a read that didn't take place", () => {
		expect(taskStatesShown(undefined)).toEqual({ statesOf: new Map(), refusal: undefined });
	});
});

describe("changesTaskStates", () => {
	it("holds for a quad of a type whose records the read states, of an invalidation or of an assertion", () => {
		for (const graph of ["Action", INVALIDATION_LABEL, EARL_LABEL.assertion]) expect(changesTaskStates(READ, [quad(graph)]), graph).toBe(true);
	});
	it("doesn't hold for another type, for a refused read or for one that didn't take place", () => {
		expect(changesTaskStates(READ, [quad("Note")])).toBe(false);
		expect(changesTaskStates(REFUSED, [quad("Action")])).toBe(false);
		expect(changesTaskStates(undefined, [quad("Action")])).toBe(false);
	});
	it("doesn't hold for a type whose records state actionStatus without being tasks, as actuality's step records, nor for a read without a task", () => {
		const steps: TTaskStatesRead = { tasks: [{ persistedAs: "SeqPath", id: "s1", states: [] }] };
		for (const graph of ["SeqPath", INVALIDATION_LABEL, EARL_LABEL.assertion]) expect(changesTaskStates(steps, [quad(graph)]), graph).toBe(false);
		expect(
			changesTaskStates(
				{
					tasks: [
						{ persistedAs: "SeqPath", id: "s1", states: [] },
						{ persistedAs: "Action", id: "a1", states: [TASK_STATE.blocked] },
					],
				},
				[quad("SeqPath")],
			),
		).toBe(false);
	});
});

describe("the Index's derived column", () => {
	it("is read for a type that declares a property beneath actionStatus, and not for another", () => {
		expect(holdsTaskStates({ properties: { actionStatus: { term: "schema:actionStatus", rel: LinkRelations.ACTION_STATUS.rel } } })).toBe(true);
		expect(holdsTaskStates({ properties: { name: { term: "as:name", rel: LinkRelations.NAME.rel } } })).toBe(false);
	});
	it("is read again on a change to the type, an invalidation or an assertion", () => {
		expect([...taskStatesReads("Action")]).toEqual(["Action", INVALIDATION_LABEL, EARL_LABEL.assertion]);
	});
});
