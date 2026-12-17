/**
 * A step that requires a qualifier (`requiresQualifiers`) is refused as its line loads where no step of that qualifier encloses it,
 * and a qualifier around a statement in which no step reads it is refused as its line loads. The refusal's cause is `invalid` at
 * the qualifier's step, with the issue stating what is missing or unread and a remedy calling or editing the qualifier's step.
 */
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { QUALIFIER, type TQualifierName } from "../../domains/qualifiers.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import type { TFeatureStep, TStepperStep } from "../domains/stepper.js";
import { stepMethodName } from "../domains/step-method.js";

const NAMES = Object.keys(QUALIFIER) as TQualifierName[];

/** The qualifier a step states, by its stepper and its action's name, or undefined where it states none. */
const qualifierOf = ({ action: { stepperName, actionName } }: TFeatureStep): TQualifierName | undefined =>
	NAMES.find((name) => QUALIFIER[name].stepper === stepperName && QUALIFIER[name].step === actionName);

/** The qualifiers whose call context `step` reads, declared explicitly or implied by its contract, read access level, or execution. */
export function qualifiersReadBy(step: TStepperStep): readonly TQualifierName[] {
	const read = new Set<TQualifierName>([...(step.readsQualifiers ?? []), ...(step.requiresQualifiers ?? [])]);
	if (step.contract?.written !== undefined || (step.contract?.changes?.length ?? 0) > 0) {
		read.add("atAccess");
		read.add("atStore");
	}
	// A step with cases reads what its cases read: a call of it runs a case, which acts, and reads at the level the case states.
	const cases = step.cases === undefined ? [] : Object.values(step.cases.of);
	if (step.readsAt !== undefined || cases.some((stated) => stated.readsAt !== undefined)) read.add("atStore");
	if (step.action !== undefined || step.context !== undefined || step.cases !== undefined) {
		read.add("holdingOnly");
		read.add("readingAt");
		read.add("onHost");
	}
	return NAMES.filter((name) => read.has(name));
}

/** Whether any descendant step inside `statements` reads `qualifier` (other than another step of `qualifier` itself). */
function anyDescendantReads(statements: ReadonlyMap<string, readonly TFeatureStep[]>, qualifier: TQualifierName): boolean {
	for (const group of statements.values()) {
		for (const child of group) {
			if (qualifierOf(child) !== qualifier && qualifiersReadBy(child.action.step).includes(qualifier)) return true;
			if (anyDescendantReads(child.statements, qualifier)) return true;
		}
	}
	return false;
}

/** Checks that every step inside `step` (including `step` itself) has every qualifier it requires enclosing it. */
function checkRequired(step: TFeatureStep, enclosing: ReadonlySet<TQualifierName>): void {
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
	for (const statements of step.statements.values()) for (const statement of statements) checkRequired(statement, inside);
}

/** Checks that every qualifier around a statement has at least one descendant step inside that statement that reads it. */
function checkRead(step: TFeatureStep): void {
	const own = qualifierOf(step);
	if (own !== undefined && !anyDescendantReads(step.statements, own)) {
		const { step: qualifierStep, phrase, provides } = QUALIFIER[own];
		throw new CausedRefusal(
			{ cause: REFUSAL_CAUSE.invalid, field: qualifierStep, issue: `no step inside ${phrase} reads it` },
			{ do: REMEDY.edit, field: qualifierStep },
			`\`${step.in}\` states ${phrase}, which states ${provides}, and no step inside it reads ${phrase}. Remove ${phrase}, or state it around a step that reads it.`,
		);
	}
	for (const statements of step.statements.values()) for (const statement of statements) checkRead(statement);
}

/** Throws the refusal of the first step of `step`, or of the statements it holds at any depth, that requires a qualifier none of the steps enclosing it states, or of any qualifier around a statement in which no step reads it. */
export function refuseUnqualified(step: TFeatureStep, enclosing: ReadonlySet<TQualifierName> = new Set()): TFeatureStep {
	checkRequired(step, enclosing);
	checkRead(step);
	return step;
}
