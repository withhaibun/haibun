/**
 * A step cell dispatched again by the person who reads it: its statement resolved, its step dispatched as a reply to the cell, and the
 * cell written with the step's path through its edit call; each part's refusal stops the parts after it.
 */
import { describe, expect, it, vi } from "vitest";
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { TRACE_SEQ_PATH } from "@haibun/core/lib/domains/protocol.js";
import { formatSeqPath } from "@haibun/core/lib/seq-path.js";
import { dispatchCellAgain, type TCellAgainScope } from "./cell-again.js";

const CELL = { persistedAs: NOTE_LABEL, id: "cell-1" };
const STATED = { statement: { functor: "updated", args: [], options: [] }, line: 'update Person "p1" {"name":"Ada"}' };
const RESOLVED = { valid: true as const, method: "GraphStepper-updateVertex", values: { label: "Person", id: "p1", data: '{"name":"Ada"}' }, readings: {} };
const EDIT = { method: "GraphStepper-updateVertex", params: { label: NOTE_LABEL, id: CELL.id } };
const PATH = [0, 1, 2];

/** A scope whose parts succeed, with each part's calls recorded. */
const scopeOf = (over: Partial<TCellAgainScope> = {}) => ({
	resolve: vi.fn<TCellAgainScope["resolve"]>(async () => ({ ok: true, value: RESOLVED })),
	dispatch: vi.fn<TCellAgainScope["dispatch"]>(async () => ({ ok: true, value: { [TRACE_SEQ_PATH]: PATH } })),
	write: vi.fn<TCellAgainScope["write"]>(async () => ({ ok: true, value: CELL })),
	...over,
});

describe("a step cell dispatched again", () => {
	it("dispatches the cell's step as a reply to the cell, and writes the cell with the step's path through its edit call", async () => {
		const scope = scopeOf();
		expect(await dispatchCellAgain(scope, CELL, STATED, EDIT)).toEqual({ ok: true, value: formatSeqPath(PATH) });
		expect(scope.resolve).toHaveBeenCalledWith(STATED.line);
		expect(scope.dispatch).toHaveBeenCalledWith(expect.objectContaining({ method: RESOLVED.method, params: RESOLVED.values, askedIn: CELL.id }));
		expect(scope.write).toHaveBeenCalledWith({ ...EDIT, params: { ...EDIT.params, data: { seqPath: formatSeqPath(PATH) } } });
	});

	it("doesn't dispatch a cell whose read doesn't offer the page's key its edit call, since it couldn't write the cell after", async () => {
		const scope = scopeOf();
		const outcome = await dispatchCellAgain(scope, CELL, STATED, undefined);
		expect(outcome.ok).toBe(false);
		expect(scope.resolve).not.toHaveBeenCalled();
		expect(scope.dispatch).not.toHaveBeenCalled();
	});

	it("returns the refusal of a statement that doesn't resolve, with its remedy, and of a refused dispatch, without writing the cell", async () => {
		const remedy = { do: "edit" as const, field: "statement" };
		const unresolved = scopeOf({ resolve: vi.fn(async () => ({ ok: true as const, value: { valid: false as const, error: "no step", completions: [], remedy } })) });
		expect(await dispatchCellAgain(unresolved, CELL, STATED, EDIT)).toEqual({ ok: false, refusal: { error: "no step", remedy } });
		expect(unresolved.dispatch).not.toHaveBeenCalled();
		const refusal = { error: "the call lacks the action GraphStepper:updateVertex" };
		const refused = scopeOf({ dispatch: vi.fn(async () => ({ ok: false as const, refusal })) });
		expect(await dispatchCellAgain(refused, CELL, STATED, EDIT)).toEqual({ ok: false, refusal });
		expect(refused.write).not.toHaveBeenCalled();
	});
});
