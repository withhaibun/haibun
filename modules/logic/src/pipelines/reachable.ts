/** The closure of steps forward from the domains a caller holds, to its fixed point. */
import type { TLacking, TReachable } from "@haibun/core/lib/domains/holdings.js";
import { FIRST_ROUNDS, reachableFacts, reachedOf, type TReachFrom } from "../derivations/reachable.js";
import { RULE_SET } from "../domains/reasoning.js";
import type { TReasoner } from "../ports.js";
import { derivedOf, type THeldDerivations } from "./held-derivations.js";

/** Returns what a caller reaches from the domains it holds over the steps it may call, and the steps that lead on but for one action it lacks. */
export async function reachedFrom(
	reasoner: TReasoner,
	from: Omit<TReachFrom, "rounds">,
	held?: THeldDerivations,
	rounds = FIRST_ROUNDS,
): Promise<{ reachable: TReachable; lacking: TLacking }> {
	const stated = { ...from, rounds };
	const reached = reachedOf(await derivedOf(reasoner, [RULE_SET.reachable], RULE_SET.reachableQuery, reachableFacts(stated), "a closure of steps", held), stated);
	// Each round but the last reaches a domain that no earlier one does, and the domains are finite, so twice as many rounds come to hold the fixed point.
	return reached ?? (await reachedFrom(reasoner, from, held, rounds * 2));
}
