/**
 * The forms of the calls a read offers, each the step's own form (`<shu-step-caller>`). The form of a call a record offers holds what the link
 * fills, and starts with the `values` a reader may change, and a reader states its one input in place, as the reason of a recall is. Each view that offers such a call opens this one form.
 * The form of the call a refusal's remedy names holds the values the remedy states, which a reader completes.
 */
import { html, type TemplateResult } from "lit";
import type { TCallLink } from "@haibun/core/lib/domains/call-links.js";
import { CALL_INVOKE } from "@haibun/core/lib/domains/index-view.js";
import type { REMEDY, TRemedy } from "@haibun/core/lib/rpc-wire.js";
import { remedyInputs } from "../derivations/step-form.js";
import "./shu-step-caller.js";

/** Returns the form of the call `link` names, titled `verb`. `succeeded` receives what the call returned, and `cancelled` follows a reader who closes the
 *  form. `others` are the calls of the same step that other records offer, which the form makes with the same input. */
export const offeredCallForm = (
	link: Pick<TCallLink, "method" | "params" | "invoke" | "waypointFills" | "fields">,
	verb: string,
	{
		succeeded,
		cancelled,
		values = {},
		others = [],
	}: { succeeded: (e: CustomEvent<unknown>) => void; cancelled: () => void; values?: Record<string, string>; others?: ReadonlyArray<Pick<TCallLink, "params" | "waypointFills">> },
): TemplateResult => html`<shu-step-caller
	step=${link.method}
	params=${JSON.stringify(link.params === undefined ? {} : link.params)}
	?inline=${link.invoke === CALL_INVOKE.inline}
	verb=${verb}
	.values=${values}
	.fills=${link.waypointFills}
	.fields=${link.fields}
	.others=${others}
	@step-success=${succeeded}
	@step-cancel=${cancelled}
></shu-step-caller>`;

/** Returns the form of the call `remedy` names. `succeeded` receives what the call returned. */
export function remedyCallForm({ step, params }: Extract<TRemedy, { do: typeof REMEDY.call }>, succeeded: (e: CustomEvent<unknown>) => void): TemplateResult {
	const { args, values } = remedyInputs(params);
	return html`<shu-step-caller step=${step} params=${JSON.stringify(args)} .values=${values} @step-success=${succeeded}></shu-step-caller>`;
}
