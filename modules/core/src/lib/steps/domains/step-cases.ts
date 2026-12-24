/**
 * A step with cases: one pattern whose parameter states which case a call runs, where each case states its own action, read level,
 * contract and act. The gate, the contract's checks and a call's records read a case as a step (`caseStep`), so a caller that holds
 * one case's action can't run another, and a case writes within its own contract.
 */
import { ActionSchema, isRead, namedStepAction, stepRequirements, type TAction, type TRequirements } from "../../domains/actions.js";
import { Origin } from "../../domains/protocol.js";
import type { TActionResult } from "../../domains/protocol.js";
import type { DomainTypes } from "../../domains/domains.js";
import { replacePlaceholders } from "./phrase.js";
import type { TFeatureStep, TStepAction, TStepCase, TStepperStep } from "./stepper.js";

/** The action a case requires where it isn't a read and doesn't state a capability: the step's own action, a dot and the case. A
 *  delegation of `Stepper:step.*` holds each case, and a delegation of the step's name alone holds none. */
export const caseAction = (stepperName: string, stepName: string, name: string): TAction => ActionSchema.parse(`${namedStepAction(stepperName, stepName)}.${name}`);

/** A pattern with the domain of each parameter `takes` names replaced by the domain it states. */
const withDomains = (pattern: string, takes: Readonly<Record<string, string>>): string =>
	replacePlaceholders(pattern, ({ name }) => (takes[name] === undefined ? undefined : `{${name}: ${takes[name]}}`));

/** The step of each case a step's cases declared, by the step and the case's name, so each call of a case reads the one step. */
const steps = new WeakMap<TStepperStep, Map<string, TStepperStep>>();

/** Returns the step a call of `name` runs: what the step states for every case, with the case's own description, contract, read
 *  level, action and act, and its pattern's parameters in the domains the case takes. Undefined where the step doesn't declare the case. */
export function caseStep(stepperName: string, stepName: string, step: TStepperStep, name: string): TStepperStep | undefined {
	const declared = step.cases?.of[name];
	if (step.cases === undefined || declared === undefined || !Object.hasOwn(step.cases.of, name)) return undefined;
	const made = steps.get(step) ?? new Map<string, TStepperStep>();
	steps.set(step, made);
	const held = made.get(name);
	if (held !== undefined) return held;
	const { cases: _cases, ...shared } = step;
	const { takes, ...own } = declared;
	const capability =
		own.capability !== undefined ? own.capability : isRead({ contract: own.contract, processGrants: shared.processGrants }) ? undefined : caseAction(stepperName, stepName, name);
	const pattern = shared.gwta === undefined || takes === undefined ? {} : { gwta: withDomains(shared.gwta, takes) };
	const view = { ...shared, ...own, ...pattern, description: `${shared.description} ${own.description}`, ...(capability === undefined ? {} : { capability }) } as TStepperStep;
	made.set(name, view);
	return view;
}

/** Returns a resolved step as the call of its case `name`: the case's step, and each parameter the case takes in a domain of its own
 *  stated in that domain, so the call's arguments are read as the case reads them. Undefined where the step doesn't declare the case. */
export function casedAction(action: TStepAction, name: string): TStepAction | undefined {
	const step = caseStep(action.stepperName, action.actionName, action.step, name);
	const takes = action.step.cases?.of[name]?.takes;
	if (step === undefined) return undefined;
	const stated =
		action.stepValuesMap === undefined ? undefined : Object.entries(action.stepValuesMap).map(([param, value]) => [param, { ...value, domain: takes?.[param] ?? value.domain }]);
	return { ...action, case: name, step, ...(stated === undefined ? {} : { stepValuesMap: Object.fromEntries(stated) }) };
}

/** The refusal of a call that states a case its step doesn't declare. */
export const undeclaredCase = ({ stepperName, actionName, step }: TStepAction, stated: string): string =>
	`step ${stepperName}.${actionName}: ${stated} isn't a case its {${step.cases?.by}} states, which are ${Object.keys(step.cases?.of ?? {}).join(", ")}`;

/** Returns a resolved step as the call of the case its line states literally, so each reader of a resolved line reads the case's
 *  step: its action, its read level and its contract. A step without cases, and a line that states its case by a variable, whose
 *  dispatch reads the case, return as they are. Throws where the line states a case the step doesn't declare. */
export function statedCase(action: TStepAction): TStepAction {
	const by = action.step.cases?.by;
	const stated = by === undefined ? undefined : action.stepValuesMap?.[by];
	if (stated === undefined || stated.origin !== Origin.quoted) return action;
	const cased = casedAction(action, stated.term);
	if (cased === undefined) throw new Error(undeclaredCase(action, stated.term));
	return cased;
}

/** A form a call of a step takes: the step itself, or one of its cases, with the case's name. */
export type TStepForm = { case?: string; step: TStepperStep };

/** Returns the forms a call of a step takes: each of its cases as a step, or the step alone where it doesn't declare cases. */
export const stepForms = (stepperName: string, stepName: string, step: TStepperStep): TStepForm[] =>
	step.cases === undefined ? [{ step }] : Object.keys(step.cases.of).map((name) => ({ case: name, step: caseStep(stepperName, stepName, step, name) as TStepperStep }));

/** Returns what each form of a step requires. A caller may call a step with cases where it holds what one of them requires. */
export const formRequirements = (stepperName: string, stepName: string, step: TStepperStep): TRequirements[] =>
	stepForms(stepperName, stepName, step).map((form) => stepRequirements(stepperName, stepName, form.step));

/** The arguments of a case's act that `takes` states, each as its domain's value. */
type TTaken<K extends Readonly<Record<string, keyof DomainTypes>>> = { [P in keyof K]: DomainTypes[K[P]] };

/** Declares a case that reads parameters in domains of its own (`takes`), whose act receives each as its domain's value, so an act that
 *  reads a parameter as another type doesn't compile. */
export const caseTaking = <const K extends Readonly<Record<string, keyof DomainTypes>>>(
	takes: K,
	stated: Omit<TStepCase, "takes" | "action"> & { action(args: TTaken<K>, featureStep: TFeatureStep): Promise<TActionResult> | TActionResult },
): TStepCase => ({ ...stated, takes, action: (args, featureStep) => stated.action(args as TTaken<K>, featureStep) });
