import { AStepper, type TStepAction } from "../steps/domains/stepper.js";
import type { TFeatures } from "../actuality/domains/actuality.js";
import { Resolver, TermRefused, type TRefusedTerm } from "../actuality/pipelines/resolver.js";
import { errorDetail } from "../domains/util.js";
import { mayCall, requiredAction, type TAction } from "../domains/actions.js";
import { requiredActions } from "../steps/domains/step-cases.js";

/**
 * Result of validating a line against registered steppers. `lacks` is the action a proven caller lacks for the one step the line
 * states and it may not call.
 */
/** The refusal of a line `text` that states a step requiring `lacks`, an action the caller doesn't hold. */
export const unheldStepSaid = (text: string, lacks: string): string => `"${text}" states a step that requires ${lacks}, which the caller doesn't hold`;

type StepValidationResult = { valid: true; action: TStepAction } | { valid: false; error: string; refused?: TRefusedTerm; lacks?: TAction };

/**
 * Validate a line against the steps of the registered steppers that a caller holding `held` may call, so a line
 * that names a step the caller doesn't hold is treated as one that doesn't name a step. Returns the matched action if valid, or
 * an error message if not. Where the caller proved a key (`proven`) and the line states exactly one step it may not call, the
 * error names the action that step requires, which the caller requests from a key that delegates it.
 */
// U-DECISION: only a proven caller receives the action an unheld step requires, as the gate's refusal names it only to a proven
// caller; an unproven caller's validation is the same for a step that exists and one that doesn't.
export function validateStep(text: string, steppers: AStepper[], held: string | string[] | undefined, proven: boolean, backgrounds?: TFeatures): StepValidationResult {
	const features = backgrounds || [];
	const resolver = new Resolver(steppers, features, (stepperName, actionName, step) =>
		requiredActions(stepperName, actionName, step).some((capability) => mayCall(held, { capability })),
	);
	try {
		const action = resolver.findSingleStepAction(text);
		// A step with cases resolves where the caller holds one of them, and the line states which: the caller holds that case, or lacks it.
		if (!mayCall(held, { capability: requiredAction(action.stepperName, action.actionName, action.step) }))
			throw new Error(`"${text}" uses a case of ${action.stepperName}.${action.actionName} that the caller isn't allowed to call`);
		return { valid: true, action };
	} catch (e) {
		const lacks = proven ? lackedAction(text, steppers, held, features) : undefined;
		if (lacks !== undefined) return { valid: false, error: unheldStepSaid(text, lacks), lacks };
		return e instanceof TermRefused ? { valid: false, error: e.message, refused: e.refused } : { valid: false, error: errorDetail(e) };
	}
}

/** The action the one step `text` states requires, where the caller holding `held` may not call it, or undefined where the line
 *  doesn't state exactly one such step. */
function lackedAction(text: string, steppers: AStepper[], held: string | string[] | undefined, features: TFeatures): TAction | undefined {
	const unheld = new Resolver(steppers, features, (stepperName, actionName, step) =>
		requiredActions(stepperName, actionName, step).some((capability) => !mayCall(held, { capability })),
	);
	try {
		const { stepperName, actionName, step } = unheld.findSingleStepAction(text);
		const required = requiredAction(stepperName, actionName, step);
		return mayCall(held, { capability: required }) ? undefined : required;
	} catch {
		return undefined;
	}
}
