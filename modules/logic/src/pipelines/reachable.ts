/** The closure of steps forward from the domains a caller holds: the steps it may call now, which are its first round, and what they reach, to its fixed point. */
import { requirementsOf } from "@haibun/core/lib/domains/actions.js";
import { DomainKeySchema, isPrimitiveDomain } from "@haibun/core/lib/domains/domains.js";
import { waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import type { StepRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import { ENTRY_KIND } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { compositesOf, referencesOf, stepSignatures, suppliesOf, type THeld } from "../derivations/goals.js";
import { FIRST_ROUNDS, reachableFacts, reachedOf, type TClosureStep, type TReached, type TReachFrom } from "../derivations/reachable.js";
import { RULE_SET } from "../domains/reasoning.js";
import type { TReasoner } from "../ports.js";
import type { TGoalScope } from "./goals.js";
import { derivedOf, type THeldDerivations } from "./held-derivations.js";

/** What a closure starts from, before the rounds it states. */
export type TForwardFrom = Omit<TReachFrom, "rounds">;

// C-DECISION: a waypoint returns the criterion it proves and no domain, since its proof and its wayfare call steps, each of which the closure reads by its own contract.
/** Returns each waypoint in scope as the closure reads a step: the domains its outcome's placeholders take, what a call of it requires, and the criterion a call of it proves. */
const waypointSteps = (registry: StepRegistry): TClosureStep[] =>
	registry.descriptors().flatMap((step): TClosureStep[] => {
		if (step.kind !== ENTRY_KIND.waypoint) return [];
		const { method, stepperName, stepName, pattern } = step;
		const inputDomains = [...new Set(Object.values(step.paramDomains).flatMap((domain) => (isPrimitiveDomain(domain) ? [] : [DomainKeySchema.parse(domain)])))];
		return [{ method, stepperName, stepName, gwta: pattern, inputDomains, outputDomains: [], proves: recordCriterionAddress(waypointTestCase(pattern)), ...requirementsOf(step) }];
	});

/** Returns what the closure of the caller of `scope` starts from, where it holds `held`. */
export function forwardFrom({ ctx: { registry, steppers, world }, held: actions }: TGoalScope, held: THeld): TForwardFrom {
	const { domains } = world;
	const signatures = [...stepSignatures(steppers), ...waypointSteps(registry)];
	return { signatures, actions, composites: compositesOf(domains), references: referencesOf(domains), held: [...suppliesOf(held, domains).keys()] };
}

/** Returns the steps a caller may call now from what it holds, what it reaches over the steps it may call, and the steps that lead on but for one action it lacks. */
export async function reachedFrom(reasoner: TReasoner, from: TForwardFrom, held?: THeldDerivations, rounds = FIRST_ROUNDS): Promise<TReached> {
	const stated = { ...from, rounds };
	const reached = reachedOf(await derivedOf(reasoner, [RULE_SET.reachable], RULE_SET.reachableQuery, reachableFacts(stated), "a closure of steps", held), stated);
	// Each round but the last reaches a domain that no earlier one does, and the domains are finite, so twice as many rounds come to hold the fixed point.
	return reached ?? (await reachedFrom(reasoner, from, held, rounds * 2));
}
