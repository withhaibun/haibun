/**
 * A step that requires a qualifier (`requiresQualifiers`) is refused as its line loads where no step of that qualifier encloses it. The
 * refusal's cause is `invalid` at the qualifier's step, with the issue that states the step that requires it, and its remedy is a call of
 * the qualifier's step, so the person states the line the qualifier's step takes around the statement.
 */
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { QUALIFIER, type TQualifierName } from "../../domains/qualifiers.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import type { TFeatureStep } from "../domains/stepper.js";
import { stepMethodName } from "../domains/step-method.js";

const NAMES = Object.keys(QUALIFIER) as TQualifierName[];

/** The qualifier a step states, by its stepper and its action's name, or undefined where it states none. */
const qualifierOf = ({ action: { stepperName, actionName } }: TFeatureStep): TQualifierName | undefined =>
	NAMES.find((name) => QUALIFIER[name].stepper === stepperName && QUALIFIER[name].step === actionName);

/** Throws the refusal of the first step of `step`, or of the statements it holds at any depth, that requires a qualifier none of the steps enclosing it states. */
export function refuseUnqualified(step: TFeatureStep, enclosing: ReadonlySet<TQualifierName> = new Set()): TFeatureStep {
	const requires = step.action.step.requiresQualifiers ?? [];
	const missing = requires.find((name) => !enclosing.has(name));
	if (missing !== undefined) {
		const { stepper, step: qualifierStep, phrase } = QUALIFIER[missing];
		const method = stepMethodName(stepper, qualifierStep);
		throw new CausedRefusal(
			{ cause: REFUSAL_CAUSE.invalid, field: qualifierStep, issue: `${step.action.stepperName}.${step.action.actionName} requires ${phrase}` },
			{ do: REMEDY.call, step: method },
			`\`${step.in}\` requires a statement of ${phrase}, which states ${QUALIFIER[missing].provides}. State it as the line ${method} takes around \`${step.in}\`.`,
		);
	}
	const own = qualifierOf(step);
	const inside = own === undefined ? enclosing : new Set([...enclosing, own]);
	for (const statements of step.statements.values()) for (const statement of statements) refuseUnqualified(statement, inside);
	return step;
}
