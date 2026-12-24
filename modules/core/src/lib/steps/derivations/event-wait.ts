/**
 * A step that waits for an event (`waitsForEvent`) waits within the limit the `until` around it states. A line that states such a step
 * outside `until` is refused as it loads, with the cause `invalid` and the remedy of calling `until`.
 */
import { HAIBUN_STEPPER } from "../domains/stepper-names.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { READING, type TFeatureStep } from "../domains/stepper.js";
import { stepMethodName } from "../domains/step-method.js";

/** The step that states a time limit, by the name a call names it. */
const UNTIL_METHOD = stepMethodName(HAIBUN_STEPPER, READING.until);
const ISSUE = "waits for an event, which until states the limit of";

/** The refusal of a wait that no `until` states the limit of, stated for what waits: a line or a call. */
export const withoutLimit = (waits: string): CausedRefusal =>
	new CausedRefusal(
		{ cause: REFUSAL_CAUSE.invalid, field: READING.until, issue: `${waits} ${ISSUE}` },
		{ do: REMEDY.call, step: UNTIL_METHOD },
		`${waits} ${ISSUE}. State it as the statement of the line ${UNTIL_METHOD} takes.`,
	);

/** Throws the refusal of the first step of `step`, or of the statements it holds at any depth, that waits for an event outside a step that reads `until`. */
export function refuseUnlimitedWaits(step: TFeatureStep, limited = false): TFeatureStep {
	if (step.action.step.waitsForEvent === true && !limited) throw withoutLimit(`\`${step.in}\``);
	const inside = limited || step.action.step.reading === READING.until;
	for (const statements of step.statements.values()) for (const statement of statements) refuseUnlimitedWaits(statement, inside);
	return step;
}
