/**
 * The form of a call a record offers whose one input a reader states in place, as the reason of a recall is: the step's own form
 * (`<shu-step-caller>`), with what the link fills already in it. Each view that offers such a call opens this one form.
 */
import { html, type TemplateResult } from "lit";
import type { TCallLink } from "@haibun/core/lib/domains/call-links.js";
import { CALL_INVOKE } from "@haibun/core/lib/domains/index-view.js";
import "./shu-step-caller.js";

/** Returns the form of the call `link` names, titled `verb`. `succeeded` receives what the call returned, and `cancelled` follows a reader who closes the
 *  form. */
export const offeredCallForm = (
	link: Pick<TCallLink, "method" | "params" | "invoke" | "waypointFills">,
	verb: string,
	{ succeeded, cancelled }: { succeeded: (e: CustomEvent<unknown>) => void; cancelled: () => void },
): TemplateResult => html`<shu-step-caller
	step=${link.method}
	params=${JSON.stringify(link.params === undefined ? {} : link.params)}
	?inline=${link.invoke === CALL_INVOKE.inline}
	verb=${verb}
	.fills=${link.waypointFills}
	@step-success=${succeeded}
	@step-cancel=${cancelled}
></shu-step-caller>`;
