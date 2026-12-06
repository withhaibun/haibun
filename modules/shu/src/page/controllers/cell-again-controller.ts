/**
 * A step cell dispatched again as a view takes it: the cell pipeline over the page's calls, which resolve the cell's statement, dispatch
 * its step under the page's key and write the cell through the call its read states.
 */
import * as z from "zod";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/typed-links.js";
import { TracedSchema } from "@haibun/core/lib/domains/protocol.js";
import { StepValidationSchema, VALIDATE_STEP_METHOD } from "@haibun/core/lib/step-discovery.js";
import type { TStatedStatement } from "@haibun/core/lib/steps/domains/statement-value.js";
import { dispatchCellAgain, type TCellAgainScope } from "../pipelines/cell-again.js";
import { outcomeOf, type TCallOutcome } from "../pipelines/call-step.js";
import { callStep, followCall, followLink } from "./read-controller.js";

/** The page's calls a step cell's dispatch makes. */
const PAGE_CELL_SCOPE: TCellAgainScope = {
	resolve: (line) => callStep(VALIDATE_STEP_METHOD, { text: line }, "cell: resolve the statement a step cell holds", StepValidationSchema),
	dispatch: (link) => followLink(link, "cell: dispatch a step cell's step again under the page's key", TracedSchema),
	write: (link) => outcomeOf(() => followCall(link, "cell: write a step cell with the path of the step that ran again", z.unknown())),
};

/** Dispatches the step cell `cell`, which holds `statement`, again under the page's key, and writes it through `edit`, the call its read
 *  states under its `edit` link. Returns the written cell's path, or the refusal of the first part refused. */
export const evaluateCellAgain = (cell: TIndividualAddress, statement: TStatedStatement, edit: TCallLink | undefined): Promise<TCallOutcome<string>> =>
	dispatchCellAgain(PAGE_CELL_SCOPE, cell, statement, edit);
