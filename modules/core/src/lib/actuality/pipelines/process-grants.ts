/**
 * The process grants of Node's permission model a run needs (review C1): the grants each stepper its config loads declares for every
 * run, and the grants each step its features reach declares. A feature reaches a step its lines state, a step a statement of a line
 * holds, and a step of each waypoint's proof or wayfare a line applies. A launcher grants a run only these.
 */
import { isUnresolved, type AStepper, type TFeatureStep, type TProcessGrant, type TWaypointRule } from "../../steps/domains/stepper.js";
import { declaredSteps } from "../../steps/derivations/predicate-registry.js";
import { parsedRule } from "./stated-rules.js";

/** The grants the steppers `steppers` declare for every run that loads them. */
export const stepperGrants = (steppers: readonly AStepper[]): TProcessGrant[] => unique(steppers.flatMap((stepper) => stepper.processGrants));

/** The grants every step of `steppers` declares. */
export const everyStepGrant = (steppers: readonly AStepper[]): TProcessGrant[] => unique(declaredSteps(steppers).flatMap(({ step }) => grantsOfStep(step)));

/** The grants of the steps one feature reaches from its resolved steps `steps`, read while the feature's scope of rules holds, and whether
 *  it reaches a line that resolves only while actuality runs: a Resolver error step, which actuality parses again where it runs. */
export function reachedGrants(steppers: readonly AStepper[], steps: readonly TFeatureStep[]): { grants: TProcessGrant[]; decidedAtRunTime: boolean } {
	const grants = new Set<TProcessGrant>();
	const visited = new Set<TWaypointRule>();
	let decidedAtRunTime = false;
	const reach = (step: TFeatureStep): void => {
		if (isUnresolved(step)) decidedAtRunTime = true;
		for (const grant of grantsOfStep(step.action.step)) grants.add(grant);
		// X-DECISION: a statement `on host` runs on another host, and a statement a combinator holds may not run at all; each counts as a
		// step the feature reaches, so a run holds the grants its statements could need.
		for (const held of step.statements.values()) held.forEach(reach);
		const { rule } = step.action.step;
		if (rule !== undefined) for (const applied of sameOutcome(steppers, rule)) reachRule(applied);
	};
	// X-DECISION: a proof proves its goal through every rule of the goal's outcome in scope, and each of them can run its wayfare, so a
	// waypoint reaches the steps of each rule of its outcome, their proofs and wayfares, and the waypoints those apply in turn.
	const reachRule = (rule: TWaypointRule): void => {
		if (visited.has(rule)) return;
		visited.add(rule);
		[...rule.proof, ...rule.wayfare].forEach(reach);
	};
	steps.forEach(reach);
	return { grants: [...grants], decidedAtRunTime };
}

/** Returns the grants a run of the features whose resolved steps `features` holds needs, beside the grants its steppers declare: each
 *  step's the features reach, and each step's of `steppers` where a stepper serves step calls or a feature reaches a line actuality parses
 *  where it runs, since such a step is named only as a run calls it. `reached` holds each feature's reach, read as its scope held. */
export function runGrants(steppers: readonly AStepper[], reached: readonly ReturnType<typeof reachedGrants>[]): TProcessGrant[] {
	// X-DECISION: a step a caller names while actuality runs, such as an RPC request, a model's tool call or a line that resolves only
	// where it runs, can be any step of a run's steppers, so such a run holds the grants every step of them declares.
	const anyStep = steppers.some(({ servesStepCalls }) => servesStepCalls) || reached.some(({ decidedAtRunTime }) => decidedAtRunTime);
	return unique([...stepperGrants(steppers), ...reached.flatMap(({ grants }) => grants), ...(anyStep ? everyStepGrant(steppers) : [])]);
}

/** Each rule in scope whose outcome is `rule`'s, `rule` among them. */
const sameOutcome = (steppers: readonly AStepper[], rule: TWaypointRule): TWaypointRule[] => [
	rule,
	...declaredSteps(steppers).flatMap(({ step }) =>
		step.rules === undefined ? [] : step.rules().flatMap((stated) => (stated.outcome === rule.outcome ? [parsedRule(step, stated)] : [])),
	),
];

const grantsOfStep = ({ processGrants }: { processGrants?: readonly TProcessGrant[] }): readonly TProcessGrant[] => (processGrants === undefined ? [] : processGrants);

const unique = <T>(items: readonly T[]): T[] => [...new Set(items)];
