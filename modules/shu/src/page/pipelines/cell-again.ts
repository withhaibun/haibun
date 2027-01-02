/**
 * A step cell dispatched again by the person who reads it: the cell's statement resolves to its step, the step is
 * dispatched under the page's own key as a reply to the cell, so the step's record replies to it and the site checks that the page's key
 * wrote the cell, and the cell is written with that step's record through the call its read states under its `edit` link, which states it
 * current. A cell whose read doesn't offer the page's key that call isn't dispatched, since the page couldn't write it after. A cell that
 * another key wrote, as a model's summary of a collection is, has its step dispatched as a call of its own: the step updates the record it
 * keeps, and the page doesn't write the cell, since the cell would read as current where its step left it unchanged. A cell
 * that states the assertion set it was proved under is proved under that set, through the `assuming` combinator, which reads: the proof
 * records no step, so the cell isn't written and stays flagged.
 */
import type * as z from "zod";
import { TRACE_RECORD } from "@haibun/core/lib/domains/protocol.js";
import type { TNote } from "@haibun/core/lib/domains/resources.js";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { PROVE_KEY } from "@haibun/core/lib/rpc-wire.js";
import type { StepValidationSchema } from "@haibun/core/lib/step-discovery.js";
import type { TStatedStatement } from "@haibun/core/lib/steps/domains/statement-value.js";
import { acts, actsInReplyTo, type TLink } from "../domains/links.js";
import type { TRecordEdit } from "../derivations/card-model.js";
import type { RecordedCallSchema } from "../derivations/step-products.js";
import { writtenByAnother, type TStepCell } from "../derivations/cell-again.js";
import { assumingLink } from "../derivations/assume-otherwise.js";
import type { TCallOutcome } from "./call-step.js";

/** What a cell's dispatch reads and calls: the step a line states, a link's call, a link's read, and the call a record's link names. */
export type TCellAgainScope = {
	readonly resolve: (line: string) => Promise<TCallOutcome<z.output<typeof StepValidationSchema>>>;
	readonly dispatch: (link: TLink) => Promise<TCallOutcome<z.output<typeof RecordedCallSchema>>>;
	readonly prove: (link: TLink) => Promise<TCallOutcome<unknown>>;
	readonly write: (link: TCallLink) => Promise<TCallOutcome<unknown>>;
};

/** How a step cell dispatched again ended: written with `writtenWith`, the record of the step that ran, left to the step whose record `ranAs` is, or proved under the assertion set it states. */
export type TCellRan = { readonly writtenWith: TIndividualAddress } | { readonly ranAs: TIndividualAddress } | { readonly assuming: TIndividualAddress };

/** A step cell dispatched again, with the write its read offers of it and the key its caller signs with. */
export type TCellDispatch = TStepCell & { readonly edit: TRecordEdit | undefined; readonly caller: string | undefined };

/** Returns the step the statement `statement` resolves to, with its values, or the refusal of a line that doesn't resolve to one. */
async function stepOf(scope: TCellAgainScope, statement: TStatedStatement): Promise<TCallOutcome<{ method: string; values: Record<string, unknown> }>> {
	const resolved = await scope.resolve(statement.line);
	if (!resolved.ok) return resolved;
	const validation = resolved.value;
	if (!validation.valid) return { ok: false, refusal: { error: validation.error, remedy: validation.remedy } };
	return { ok: true, value: { method: validation.method, values: validation.values } };
}

/** The refusal of dispatching the step of `cell` again where its read doesn't offer the edit that keeps the cell. */
export const withoutEditRefusal = ({ persistedAs, id }: TCellDispatch["cell"]): string =>
	`the ${persistedAs} "${id}" doesn't offer this page's key its edit call, so its step isn't dispatched again`;

/** Dispatches the step cell `cell`, which holds `statement`, again. A cell that states `assuming` is proved under that set, and isn't
 *  written, and neither is one that another key wrote. Another is written through `edit` at its level with the record of the step that ran. Returns how it ended, or the refusal of the first part
 *  refused. */
export async function dispatchCellAgain(scope: TCellAgainScope, dispatched: TCellDispatch): Promise<TCallOutcome<TCellRan>> {
	const { cell, statement, edit, assuming, caller } = dispatched;
	if (assuming !== undefined) {
		const step = await stepOf(scope, statement);
		if (!step.ok) return step;
		const proved = await scope.prove(assumingLink(assuming, step.value.method, step.value.values));
		return proved.ok ? { ok: true, value: { assuming } } : proved;
	}
	if (writtenByAnother(dispatched, caller)) {
		const step = await stepOf(scope, statement);
		if (!step.ok) return step;
		const ran = await scope.dispatch(acts(step.value.method, step.value.values));
		return ran.ok ? { ok: true, value: { ranAs: ran.value[TRACE_RECORD] } } : ran;
	}
	if (edit === undefined) return { ok: false, refusal: { error: withoutEditRefusal(cell), remedy: PROVE_KEY } };
	const step = await stepOf(scope, statement);
	if (!step.ok) return step;
	const ran = await scope.dispatch(actsInReplyTo(step.value.method, step.value.values, cell.id));
	if (!ran.ok) return ran;
	const seqPath = ran.value[TRACE_RECORD].id;
	// The Note's own field that names the record of the step that wrote it.
	const data: Required<Pick<TNote, "seqPath">> = { seqPath };
	const written = await scope.write(edit(data));
	return written.ok ? { ok: true, value: { writtenWith: ran.value[TRACE_RECORD] } } : written;
}
