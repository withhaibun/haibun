/** The pane a step's response names, opened through the pane controller. It is apart from the pane controller, so a bundle
 *  that doesn't open a pane from a step's response doesn't hold the parse of one. */
import { parseAffordanceProduct } from "../derivations/affordances.js";
import { requestPane } from "./pane-controller.js";

/** Opens the pane a step's response names: a response that names a component opens it with the step's products, and one
 *  that names the record it is about opens that record's pane, whose view presents them. Returns what the response names. A
 *  step caller, a record's steps and the affordances panel call this when a step returns. */
export function dispatchAffordanceFromResponse(response: unknown): ReturnType<typeof parseAffordanceProduct> {
	const action = parseAffordanceProduct(response);
	if (action.kind === "open-component") requestPane({ paneType: "component", tag: action.component, label: action.label, data: action.products });
	else if (action.kind === "present-about") requestPane({ paneType: "entity", ...action.about, data: action.products });
	return action;
}
