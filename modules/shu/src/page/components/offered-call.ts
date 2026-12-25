/**
 * The forms of the calls a read offers, each the step's own form (`<shu-step-caller>`). The form of a call a record offers holds what the link
 * fills, and a reader states its one input in place, as the reason of a recall is. Each view that offers such a call opens this one form.
 * The form of the call a refusal's remedy names holds the values the remedy states, which a reader completes.
 */
import { html, type TemplateResult } from "lit";
import type { TCallLink } from "@haibun/core/lib/domains/call-links.js";
import { CALL_INVOKE } from "@haibun/core/lib/domains/index-view.js";
import type { REMEDY, TRemedy } from "@haibun/core/lib/rpc-wire.js";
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

/** Returns the form of the call `remedy` names. `succeeded` receives what the call returned. */
// C-DECISION: a text the remedy states is fixed, as the type of the record it creates is, since the refused read settles it. A record it states starts
// the form's inputs, so the reader reads each value the link stated beside the fields the type declares, and completes them.
export function remedyCallForm({ step, params = {} }: Extract<TRemedy, { do: typeof REMEDY.call }>, succeeded: (e: CustomEvent<unknown>) => void): TemplateResult {
	const stated = Object.entries(params);
	const fixed = Object.fromEntries(stated.filter(([, value]) => typeof value === "string"));
	const values = Object.fromEntries(stated.flatMap(([param, value]) => (param in fixed ? [] : [[param, JSON.stringify(value)]])));
	return html`<shu-step-caller step=${step} params=${JSON.stringify(fixed)} .values=${values} @step-success=${succeeded}></shu-step-caller>`;
}
