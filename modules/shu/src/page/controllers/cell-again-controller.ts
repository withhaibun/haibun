/**
 * A step cell dispatched again as a view takes it: the cell pipeline over the page's calls, which resolve the cell's statement, dispatch
 * its step under the page's key and write the cell through the call its read states, or prove its step under the assertion set it states.
 */
import * as z from "zod";
import { RecordedCallSchema } from "../derivations/step-products.js";
import { StepValidationSchema, VALIDATE_STEP_METHOD } from "@haibun/core/lib/step-discovery.js";
import { dispatchCellAgain, type TCellAgainScope, type TCellDispatch, type TCellRan } from "../pipelines/cell-again.js";
import { outcomeOf, type TCallOutcome } from "../pipelines/call-step.js";
import { callStep, followCall, followLink } from "./read-controller.js";

export type { TCellRan };

/** The page's calls a step cell's dispatch makes. */
const PAGE_CELL_SCOPE: TCellAgainScope = {
	resolve: (line) => callStep(VALIDATE_STEP_METHOD, { text: line }, "cell: resolve the statement a step cell holds", StepValidationSchema),
	dispatch: (link) => followLink(link, "cell: dispatch a step cell's step again under the page's key", RecordedCallSchema),
	prove: (link) => followLink(link, "cell: prove a step cell's step again under the assertion set it states", z.unknown()),
	write: (link) => outcomeOf(() => followCall(link, "cell: write a step cell with the path of the step that ran again", z.unknown())),
};

/** Dispatches the step cell `dispatched` names again under the page's key, and writes it through the call its read states under its
 *  `edit` link, or proves it under the assertion set it states. Returns how it ended, or the refusal of the first part refused. */
export const evaluateCellAgain = (dispatched: TCellDispatch): Promise<TCallOutcome<TCellRan>> => dispatchCellAgain(PAGE_CELL_SCOPE, dispatched);
