/** What a view draws of a read (`page/controllers/load-controller.ts`): one wait before and while it is under way, what it completed with, and its
 *  refusal, whose remedy names the call the reader makes again. A read again that failed leaves the view on what an earlier read returned, so its
 *  refusal is drawn above that, whichever view draws it. */
import { html, nothing, type TemplateResult } from "lit";
import type { LoadController } from "../controllers/load-controller.js";
import type { StepCallController } from "../controllers/step-call-controller.js";
import { LOAD_STATUS } from "../domains/load.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { ShuElement } from "./shu-element.js";
import "./shu-refusal.js";
import { emptyState, waitingInLineTpl, waitingTpl } from "./empty-state.js";

/** The statement above what an earlier read returned that the last read was refused. */
export const READ_EARLIER = "The last read was refused, so this shows what an earlier one returned.";

/** What a view draws in place of the wait before a read starts, or of a refusal alone, and whether its wait stays in a line of text. */
type TOwnRenders = { pending?: () => TemplateResult | typeof nothing; failed?: (refusal: TPageRefusal) => TemplateResult; inLine?: true };

/** A refusal with its remedy as a control, under the page target `target` where the view names one. `approval` is the address of the approval page
 *  on the refused call, where the person's approval is its remedy. */
export const refusalTpl = (refusal: TPageRefusal, { target, approval }: { target?: string; approval?: string | undefined } = {}): TemplateResult =>
	html`<shu-refusal data-concern=${target ?? nothing} .refusal=${refusal} .approval=${approval}></shu-refusal>`;
ShuElement.refusalTpl = refusalTpl;

/** The refusal of the step call `call`, with the approval page on it where the person's approval is its remedy, under the page target `target` where
 *  the view names one, and nothing where the call wasn't refused. */
export const callRefusalTpl = ({ refusal, approval }: StepCallController, target?: string): TemplateResult | typeof nothing =>
	refusal === undefined ? nothing : refusalTpl(refusal, { target, approval });

/** The refusal of a read again, above what the view still shows of an earlier read. */
export const readEarlierTpl = (refusal: TPageRefusal, target?: string): TemplateResult => emptyState({ message: READ_EARLIER, next: refusalTpl(refusal, { target }) });

/** The read `load`: a wait that states `reading`, what `completed` draws of what the read completed with, and its refusal. */
export const loadTpl = <T>(
	load: LoadController<T>,
	reading: TemplateResult,
	completed: (page: T) => unknown,
	{ pending, failed = (refusal) => refusalTpl(refusal), inLine }: TOwnRenders = {},
): TemplateResult => {
	const running = () => (inLine ? waitingInLineTpl : waitingTpl)(html`${reading}…`, load.signal);
	return html`${load.missed === undefined ? nothing : readEarlierTpl(load.missed)}${load.render<unknown>({ pending: pending ?? running, running, completed, failed })}`;
};

/** The refusal of the read `load`, for a view that draws what the read returns elsewhere, under the page target `target` where the view names one, and
 *  nothing where the last read wasn't refused. */
export function loadRefusalTpl<T>({ missed, state }: LoadController<T>, target?: string): TemplateResult | typeof nothing {
	if (missed !== undefined) return readEarlierTpl(missed, target);
	return state.status === LOAD_STATUS.FAILED ? refusalTpl(state.refusal, { target }) : nothing;
}
