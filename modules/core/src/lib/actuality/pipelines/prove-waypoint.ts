/**
 * A waypoint's verdict as its proof gives it now, without running its wayfare (the waypoint roadmap's L4). A proof reads, so proving
 * it leaves what it reads as it was, and the verdict keeps unknown apart from refuted. A waypoint that takes arguments is proved where a
 * line binds them, so here it is unknown, naming them, and so is a waypoint whose proof states a line the loaded steppers don't resolve.
 */
import { VERDICT, verdictOf, type TVerdict } from "../../domains/protocol.js";
import { TEST_VERDICT_OF_OUTCOME } from "../../domains/earl.js";
import type { TClaimAssertion } from "../../records/domains/correction.js";
import { phraseParts } from "../../steps/domains/phrase.js";
import { isUnresolved, type TFeatureStep, type TWaypointRule } from "../../steps/domains/stepper.js";
import { refusalError } from "../../transport/domains/rpc-wire.js";
import { heldToDomains } from "./resolver.js";
import { savedLinesContext } from "./saved-lines.js";
import { proveStatements, type DispatchContext } from "./step-dispatch.js";

/** A waypoint's verdict, and its cause where it isn't proved. */
export type TWaypointVerdict = { verdict: typeof VERDICT.proved } | { verdict: Exclude<TVerdict, typeof VERDICT.proved>; cause: string };

/** Proves the proof of `rule` under `parent`, in the context `ctx` dispatches in, and returns its verdict and its cause. */
export async function proveWaypoint(ctx: DispatchContext, parent: TFeatureStep, rule: TWaypointRule): Promise<TWaypointVerdict> {
	const slots = phraseParts(rule.pattern).map(({ name }) => name);
	if (slots.length > 0) return { verdict: VERDICT.unknown, cause: `the waypoint takes ${slots.join(", ")}, so it is proved where a line binds them` };
	if (rule.proof.length === 0) return { verdict: VERDICT.unknown, cause: "the waypoint states a wayfare alone, so its verdict is read where it runs" };
	const proof = heldToDomains(ctx.steppers, rule.proof);
	// A line the loaded steppers don't resolve leaves the waypoint open here, and a config that loads its stepper proves it.
	const unresolved = proof.find(isUnresolved);
	if (unresolved !== undefined) return { verdict: VERDICT.unknown, cause: `the steppers loaded here don't resolve \`${unresolved.in}\`` };
	const context = await savedLinesContext(ctx.world, rule);
	if ("refused" in context) return { verdict: VERDICT.unknown, cause: refusalError(context).message };
	const proved = await context(() => proveStatements(ctx, parent, proof));
	if (proved.ok) return { verdict: VERDICT.proved };
	const verdict = verdictOf(proved);
	if (verdict === VERDICT.proved)
		throw new Error(`the proof of "${rule.outcome}" failed, yet its result gives the verdict proved. A failed proof can't have that verdict: ${proved.errorMessage}`);
	return { verdict, cause: proved.errorMessage };
}

/** Returns the verdict the EARL assertion `asserted` states of a waypoint: its outcome's verdict, with what the assertion's result states
 *  as the cause where it isn't proved. A waypoint's verdict is the engine's latest assertion of its test case, which its reader doesn't prove
 *  again. */
export const assertedWaypointVerdict = ({ outcome, info }: Pick<TClaimAssertion, "outcome" | "info">): TWaypointVerdict => {
	const verdict = TEST_VERDICT_OF_OUTCOME[outcome];
	return verdict === VERDICT.proved ? { verdict } : { verdict, cause: info ?? `the assertion of the waypoint states ${outcome}` };
};
