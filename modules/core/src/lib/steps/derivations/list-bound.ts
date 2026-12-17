/**
 * A step that lists under a limit (`requiresListLimit`) reads its source under the limit the `limited to` around it states. A line that
 * states such a step outside `limited to` is refused as it loads, with the cause `invalid` and the remedy of calling `limited to`.
 */
import { withoutListLimit } from "../domains/query-bound.js";
import { LIMITED_TO_METHOD } from "../domains/step-discovery.js";
import { stepMethodName } from "../domains/step-method.js";
import type { TFeatureStep } from "../domains/stepper.js";

/** Throws the refusal of the first step of `step`, or of the statements it holds at any depth, that lists under a limit outside a step of `limited to`. */
export function refuseUnboundedLists(step: TFeatureStep, limited = false): TFeatureStep {
	if (step.action.step.requiresListLimit === true && !limited) throw withoutListLimit(`\`${step.in}\``);
	const inside = limited || stepMethodName(step.action.stepperName, step.action.actionName) === LIMITED_TO_METHOD;
	for (const statements of step.statements.values()) for (const statement of statements) refuseUnboundedLists(statement, inside);
	return step;
}
