/**
 * A step cell dispatched again by the person who reads it: its statement resolved, its step dispatched as a reply to the cell, and the
 * cell written at its level with the step's record through its edit call; each part's refusal stops the parts after it. A cell that states an assertion
 * set is proved under the set and isn't written.
 */
import { PAGE_AGAIN } from "../domains/refusal.js";
import { describe, expect, it, vi } from "vitest";
import { NOTE_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { TRACE_RECORD } from "@haibun/core/lib/domains/protocol.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { ASSUMING_PARAM, RPC_METHOD } from "../../domains/elements.js";
import { recordEditOf } from "../derivations/card-model.js";
import { acts } from "../domains/links.js";
import { dispatchCellAgain, type TCellAgainScope } from "./cell-again.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const UPDATE_VERTEX = stepMethodName("GraphStepper", "updateVertex");

const CELL = { persistedAs: NOTE_LABEL, id: "cell-1" };
const STATED = { statement: { functor: "updated", args: [], options: [] }, line: 'update Person "p1" {"name":"Ada"}' };
const RESOLVED = { valid: true as const, method: UPDATE_VERTEX, values: { label: "Person", id: "p1", data: '{"name":"Ada"}' }, readings: {} };
const EDIT = { method: UPDATE_VERTEX, params: { label: NOTE_LABEL, id: CELL.id } };
/** The record of the step the cell's dispatch ran. */
const RAN = "1790000000000-0.0.1.2";
const SET = { persistedAs: EARL_LABEL.assertionSet, id: "set-1" };
const EDITED = recordEditOf({ _links: { edit: EDIT }, accessLevel: Access.unrestricted });
const KEY = "did:key:z6MkReader";
const DISPATCHED = { cell: CELL, statement: STATED, author: KEY, edit: EDITED, caller: KEY };

/** A scope whose parts succeed, with each part's calls recorded. */
const scopeOf = (over: Partial<TCellAgainScope> = {}) => ({
	resolve: vi.fn<TCellAgainScope["resolve"]>(async () => ({ ok: true, value: RESOLVED })),
	dispatch: vi.fn<TCellAgainScope["dispatch"]>(async () => ({ ok: true, value: { [TRACE_RECORD]: { persistedAs: SEQ_PATH_LABEL, id: RAN } } })),
	prove: vi.fn<TCellAgainScope["prove"]>(async () => ({ ok: true, value: {} })),
	write: vi.fn<TCellAgainScope["write"]>(async () => ({ ok: true, value: CELL })),
	...over,
});

describe("a step cell dispatched again", () => {
	it("dispatches the cell's step as a reply to the cell, and writes the cell with the step's record through its edit call", async () => {
		const scope = scopeOf();
		expect(await dispatchCellAgain(scope, DISPATCHED)).toEqual({ ok: true, value: { writtenWith: { persistedAs: SEQ_PATH_LABEL, id: RAN } } });
		expect(scope.resolve).toHaveBeenCalledWith(STATED.line);
		expect(scope.dispatch).toHaveBeenCalledWith(expect.objectContaining({ method: RESOLVED.method, params: RESOLVED.values, askedIn: CELL.id }));
		expect(scope.write).toHaveBeenCalledWith({ ...EDIT, params: { ...EDIT.params, data: { seqPath: RAN, accessLevel: Access.unrestricted } } });
	});

	it("doesn't dispatch a cell whose read doesn't offer the page's key its edit call, since it couldn't write the cell after", async () => {
		const scope = scopeOf();
		const outcome = await dispatchCellAgain(scope, { ...DISPATCHED, edit: undefined });
		expect(outcome.ok).toBe(false);
		expect(scope.resolve).not.toHaveBeenCalled();
		expect(scope.dispatch).not.toHaveBeenCalled();
	});

	it("dispatches the step of a cell that another key wrote as a call of its own, which needs no edit call, and doesn't write the cell", async () => {
		const scope = scopeOf();
		const outcome = await dispatchCellAgain(scope, { ...DISPATCHED, author: "did:key:z6MkModel", edit: undefined });
		expect(outcome).toEqual({ ok: true, value: { ranAs: { persistedAs: SEQ_PATH_LABEL, id: RAN } } });
		expect(scope.dispatch, "not as a reply to the cell").toHaveBeenCalledWith(acts(RESOLVED.method, RESOLVED.values));
		expect(scope.write).not.toHaveBeenCalled();
	});

	it("returns the refusal of a statement that doesn't resolve, with its remedy, and of a refused dispatch, without writing the cell", async () => {
		const remedy = { do: "edit" as const, field: "statement" };
		const unresolved = scopeOf({ resolve: vi.fn(async () => ({ ok: true as const, value: { valid: false as const, error: "no step", completions: [], remedy } })) });
		expect(await dispatchCellAgain(unresolved, DISPATCHED)).toEqual({ ok: false, refusal: { error: "no step", remedy } });
		expect(unresolved.dispatch).not.toHaveBeenCalled();
		const refusal = { error: "the call lacks the action GraphStepper:updateVertex", remedy: PAGE_AGAIN };
		const refused = scopeOf({ dispatch: vi.fn(async () => ({ ok: false as const, refusal })) });
		expect(await dispatchCellAgain(refused, DISPATCHED)).toEqual({ ok: false, refusal });
		expect(refused.write).not.toHaveBeenCalled();
	});

	it("proves a cell that states an assertion set under the set, as a read, and neither dispatches its step as a reply nor writes the cell", async () => {
		const scope = scopeOf();
		expect(await dispatchCellAgain(scope, { ...DISPATCHED, edit: undefined, assuming: SET })).toEqual({ ok: true, value: { assuming: SET } });
		const statements = { method: RESOLVED.method, params: RESOLVED.values };
		expect(scope.prove).toHaveBeenCalledWith({
			method: RPC_METHOD.ASSUMING,
			params: { [ASSUMING_PARAM.set]: SET, [ASSUMING_PARAM.statements]: statements },
			summary: undefined,
			asks: "read",
		});
		expect(scope.dispatch).not.toHaveBeenCalled();
		expect(scope.write).not.toHaveBeenCalled();
	});

	it("returns the refusal of a proof under a set, as of a statement that writes", async () => {
		const refusal = { error: "the statement isn't a read", remedy: PAGE_AGAIN };
		const refused = scopeOf({ prove: vi.fn(async () => ({ ok: false as const, refusal })) });
		expect(await dispatchCellAgain(refused, { ...DISPATCHED, assuming: SET })).toEqual({ ok: false, refusal });
		expect(refused.write).not.toHaveBeenCalled();
	});
});
