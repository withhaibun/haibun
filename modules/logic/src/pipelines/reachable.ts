/** The closure of steps forward from the domains a caller holds: the steps it may call now, which are its first round, and what they reach, to its fixed point. */
import type { TPathStep } from "@haibun/core/lib/domains/holdings.js";
import { compositesOf, referencesOf, stepSignatures, suppliesOf, type THeld } from "../derivations/goals.js";
import { FIRST_ROUNDS, reachableFacts, reachedOf, readyOf, type TReached, type TReachFrom } from "../derivations/reachable.js";
import { RULE_SET } from "../domains/reasoning.js";
import type { TReasoner } from "../ports.js";
import type { TGoalScope } from "./goals.js";
import { derivedOf, type THeldDerivations } from "./held-derivations.js";

/** What a closure starts from, before the rounds it states. */
export type TForwardFrom = Omit<TReachFrom, "rounds">;

/** Returns what the closure of the caller of `scope` starts from, where it holds `held`. */
export function forwardFrom({ ctx: { steppers, world }, held: actions }: TGoalScope, held: THeld): TForwardFrom {
	const { domains } = world;
	return { signatures: stepSignatures(steppers), actions, composites: compositesOf(domains), references: referencesOf(domains), held: [...suppliesOf(held, domains).keys()] };
}

/** Returns the steps a caller may call now from the domains it holds. */
// C-DECISION: the steps callable now are read by a session of their own over the closure's rules with no later round, since a read of the unification needs them alone, and a
// session of every round takes many times as long.
export async function readyFrom(reasoner: TReasoner, from: TForwardFrom, held?: THeldDerivations): Promise<TPathStep[]> {
	const stated = { ...from, rounds: 0 };
	return readyOf(await derivedOf(reasoner, [RULE_SET.reachable], RULE_SET.readyQuery, reachableFacts(stated), "a closure's first round", held), stated);
}

/** Returns what a caller reaches from the domains it holds over the steps it may call, and the steps that lead on but for one action it lacks. */
export async function reachedFrom(reasoner: TReasoner, from: TForwardFrom, held?: THeldDerivations, rounds = FIRST_ROUNDS): Promise<TReached> {
	const stated = { ...from, rounds };
	const reached = reachedOf(await derivedOf(reasoner, [RULE_SET.reachable], RULE_SET.reachableQuery, reachableFacts(stated), "a closure of steps", held), stated);
	// Each round but the last reaches a domain that no earlier one does, and the domains are finite, so twice as many rounds come to hold the fixed point.
	return reached ?? (await reachedFrom(reasoner, from, held, rounds * 2));
}
