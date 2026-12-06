/**
 * A step cell dispatched again by the person who reads it (operator decision D6): the cell's statement resolves to its step, the step is
 * dispatched under the page's own key as a reply to the cell, so the step's record replies to it and the site checks that the page's key
 * wrote the cell, and the cell is written with that step's path through the call its read states under its `edit` link, which states it
 * current. A cell whose read doesn't offer the page's key that call isn't dispatched, since the page couldn't write it after.
 */
import type * as z from "zod";
import type { TNote } from "@haibun/core/lib/domains/resources.js";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/typed-links.js";
import { TRACE_SEQ_PATH, type TracedSchema } from "@haibun/core/lib/domains/protocol.js";
import { formatSeqPath } from "@haibun/core/lib/seq-path.js";
import type { StepValidationSchema } from "@haibun/core/lib/step-discovery.js";
import type { TStatedStatement } from "@haibun/core/lib/steps/domains/statement-value.js";
import { actsInReplyTo, type TLink } from "../domains/links.js";
import type { TCallOutcome } from "./call-step.js";

/** What a cell's dispatch reads and calls: the step a line states, a link's call, and the call a record's link names. */
export type TCellAgainScope = {
	readonly resolve: (line: string) => Promise<TCallOutcome<z.output<typeof StepValidationSchema>>>;
	readonly dispatch: (link: TLink) => Promise<TCallOutcome<z.output<typeof TracedSchema>>>;
	readonly write: (link: TCallLink) => Promise<TCallOutcome<unknown>>;
};

/** Dispatches the step cell `cell`, which holds `statement`, again, and writes it through `edit`, the call its read states under its
 *  `edit` link, with the path of the step that ran. Returns the written cell's path, or the refusal of the first part refused. */
export async function dispatchCellAgain(scope: TCellAgainScope, cell: TIndividualAddress, statement: TStatedStatement, edit: TCallLink | undefined): Promise<TCallOutcome<string>> {
	if (edit === undefined)
		return { ok: false, refusal: { error: `the ${cell.persistedAs} "${cell.id}" doesn't offer this page's key its edit call, so its step isn't dispatched again` } };
	const resolved = await scope.resolve(statement.line);
	if (!resolved.ok) return resolved;
	const validation = resolved.value;
	if (!validation.valid) return { ok: false, refusal: { error: validation.error, ...(validation.remedy === undefined ? {} : { remedy: validation.remedy }) } };
	const ran = await scope.dispatch(actsInReplyTo(validation.method, validation.values, cell.id));
	if (!ran.ok) return ran;
	const seqPath = formatSeqPath(ran.value[TRACE_SEQ_PATH]);
	// The Note's own field that states the path of the step that wrote it.
	const data: Required<Pick<TNote, "seqPath">> = { seqPath };
	const written = await scope.write({ ...edit, params: { ...edit.params, data } });
	return written.ok ? { ok: true, value: seqPath } : written;
}
