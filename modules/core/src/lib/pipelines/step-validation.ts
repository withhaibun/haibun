import { AStepper, type TStepAction } from "../steps/domains/stepper.js";
import { Resolver, TermRefused, type TRefusedTerm } from "../actuality/pipelines/resolver.js";
import { errorDetail } from "../domains/util.js";
import { lackedAction, mayCall, stepRequirements, type TAction } from "../domains/actions.js";

/**
 * Result of validating a line against registered steppers. `lacks` is the action a proven caller lacks for the one step the line
 * states and it may not call.
 */
/** The refusal of a line `text` that states a step requiring `lacks`, an action the caller doesn't hold. */
export const unheldStepSaid = (text: string, lacks: string): string => `"${text}" states a step that requires ${lacks}, which the caller doesn't hold`;

type StepValidationResult = { valid: true; action: TStepAction } | { valid: false; error: string; refused?: TRefusedTerm; lacks?: TAction };

/**
 * Validate a line against the steps of the registered steppers. Returns the action the line states if valid, or an error message if not.
 * Where the caller proved a key (`proven`), the line is read among every step, as a feature reads it, and a line that states a step the
 * caller may not call is refused with the action that step requires, which the caller requests from a key that delegates it. An unproven
 * caller's line is read among the steps that a caller holding `held` may call.
 */
// U-DECISION: only a proven caller receives the action an unheld step requires, as the gate's refusal names it only to a proven
// caller; an unproven caller's validation is the same for a step that exists and one that doesn't.
// C-DECISION: a proven caller's line isn't read as another step the caller may call, so `given x as show vars` isn't the text "show vars" where the caller may bind a
// value and not a statement's products.
export function validateStep(text: string, steppers: AStepper[], held: string | string[] | undefined, proven: boolean): StepValidationResult {
	const resolver = new Resolver(steppers, [], (stepperName, actionName, step) => proven || mayCall(held, stepRequirements(stepperName, actionName, step)));
	try {
		const action = resolver.findSingleStepAction(text);
		const lacks = lackedAction(held, stepRequirements(action.stepperName, action.actionName, action.step));
		return lacks === undefined ? { valid: true, action } : { valid: false, error: unheldStepSaid(text, lacks), lacks };
	} catch (e) {
		return e instanceof TermRefused ? { valid: false, error: e.message, refused: e.refused } : { valid: false, error: errorDetail(e) };
	}
}
