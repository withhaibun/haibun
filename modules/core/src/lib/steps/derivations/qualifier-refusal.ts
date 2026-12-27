/**
 * A step that requires a qualifier (`requiresQualifiers`) is refused as its line loads where no step of that qualifier encloses it, and as
 * it is dispatched where its call doesn't hold the qualifier's value,
 * and a qualifier around a statement in which no step reads it is refused as its line loads. The refusal's cause is `invalid` at
 * the qualifier's step, with the issue stating what is missing or unread and a remedy calling or editing the qualifier's step. A step
 * sent to another host reads only the qualifiers its statement states inside `on host`.
 */
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { QUALIFIER, type TQualifierName, type TRequirableQualifier } from "../../domains/qualifiers.js";
import { refusalError, CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { isUnresolved, type TFeatureStep, type TStepperStep } from "../domains/stepper.js";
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
	if (step.readsRecordsAt !== undefined) read.add("atStore");
	// The context of a step that applies a rule is the rule's own, so what reads a qualifier is the lines of the rule.
	if (step.action !== undefined || (step.context !== undefined && step.rule === undefined)) {
		read.add("holdingOnly");
		read.add("confirming");
		read.add("readingAt");
		read.add("onHost");
	}
	return NAMES.filter((name) => read.has(name));
}

// C-DECISION: a statement sent to another host is read there within the contexts it states itself, since a call carries no context of this
// process, so its steps don't read a qualifier written outside `on host`. A descriptor of the host's steps doesn't state what they read: the
// host refuses a qualifier inside the statement that none of its own steps reads, as it parses the statement.
/** Whether `child` reads `qualifier`: a step that sends its statement to another host reads what it declares, the actions its own call
 *  holds and the host, and not the level its caller reads at, which the call doesn't carry. */
const stepReads = (child: TFeatureStep, qualifier: TQualifierName): boolean =>
	qualifierOf(child) !== qualifier && !(qualifierOf(child) === "onHost" && qualifier === "readingAt") && qualifiersReadBy(child.action.step).includes(qualifier);

/** Whether any of `steps`, or a step it holds in its statements or in the proof and the wayfare of the waypoint it applies, reads `qualifier` (other than another step of
 *  `qualifier` itself), without the steps sent to another host, which read a qualifier only inside `on host`. A line that doesn't resolve isn't
 *  judged, so its own error is the one stated. An outcome in `followed` is read once. */
const anyReads = (steps: readonly TFeatureStep[], qualifier: TQualifierName, followed: Set<string>): boolean =>
	steps.some((child) => {
		if (isUnresolved(child) || stepReads(child, qualifier)) return true;
		if (qualifier !== "onHost" && qualifierOf(child) === "onHost") return false;
		if (anyReads([...child.statements.values()].flat(), qualifier, followed)) return true;
		const { rule } = child.action.step;
		if (rule === undefined || followed.has(rule.outcome)) return false;
		followed.add(rule.outcome);
		return anyReads([...rule.proof, ...rule.wayfare], qualifier, followed);
	});

/** Refuses `step` where it requires a qualifier that `stated` doesn't hold of what encloses it. */
export function refuseUnstated(step: TFeatureStep, stated: (name: TRequirableQualifier) => boolean): void {
	const missing = step.action.step.requiresQualifiers?.find((name) => !stated(name));
	if (missing === undefined) return;
	const { stepper, step: qualifierStep, phrase, provides } = QUALIFIER[missing];
	const method = stepMethodName(stepper, qualifierStep);
	throw new CausedRefusal(
		{ cause: REFUSAL_CAUSE.invalid, field: qualifierStep, issue: `${step.action.stepperName}.${step.action.actionName} requires ${phrase}` },
		{ do: REMEDY.call, step: method },
		`\`${step.in}\` requires a statement of ${phrase}, which states ${provides}. State it as the line ${method} takes around \`${step.in}\`.`,
	);
}

/** Checks that every step inside `step` (including `step` itself) has every qualifier it requires enclosing it. */
function checkRequired(step: TFeatureStep, enclosing: ReadonlySet<TQualifierName>): void {
	refuseUnstated(step, (name) => enclosing.has(name));
	const own = qualifierOf(step);
	// The call that sends a statement to another host carries no context of this process, so a step there requires its qualifier inside `on host`.
	const inside = own === undefined ? enclosing : new Set([...(own === "onHost" ? [] : enclosing), own]);
	for (const statements of step.statements.values()) for (const statement of statements) checkRequired(statement, inside);
}

/** Checks that every qualifier around a statement has at least one descendant step inside that statement that reads it. */
function checkRead(step: TFeatureStep): void {
	const own = qualifierOf(step);
	if (own !== undefined && !anyReads([...step.statements.values()].flat(), own, new Set())) {
		const { step: qualifierStep, phrase, provides } = QUALIFIER[own];
		throw refusalError(
			fieldRefusal(qualifierStep, `no step inside ${phrase} reads it`),
			`\`${step.in}\` states ${phrase}, which states ${provides}, and no step inside it reads ${phrase}. Remove ${phrase}, or state it around a step that reads it. A step inside ${QUALIFIER.onHost.phrase} runs at another host, so state ${phrase} inside ${QUALIFIER.onHost.phrase} for it.`,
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
