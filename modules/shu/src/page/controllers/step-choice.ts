/**
 * The choice of a step a view hands to the actions bar, which opens the step's form with what the choice states. A view of any bundle, wherever it stands in
 * the page, chooses a step through this one request.
 */
import type { REMEDY, TRemedy } from "@haibun/core/lib/rpc-wire.js";
import { SHU_EVENT } from "../../domains/elements.js";
import type { TStepChoice } from "../../domains/schemas.js";
import { remedyInputs } from "../derivations/step-form.js";

/** Requests the form of the step `choice` names, from the element `from`. */
export const chooseStep = (from: EventTarget, choice: TStepChoice): void => {
	from.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_CHOOSE, { detail: choice, bubbles: true, composed: true }));
};

/** Requests the form of the call a remedy names, from the element `from`. The form holds the values the remedy states, which a reader completes. */
export const chooseRemedyCall = (from: EventTarget, { step, params }: Extract<TRemedy, { do: typeof REMEDY.call }>): void => {
	chooseStep(from, { method: step, ...remedyInputs(params) });
};
