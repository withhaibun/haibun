/**
 * A waypoint's verdict as its proof gives it now, without running its wayfare (the waypoint roadmap's L4). A proof reads, so proving
 * it leaves what it reads as it was, and the verdict keeps unknown apart from refuted. A waypoint that takes arguments is proved where a
 * line binds them, so here it is unknown, naming them, and so is a waypoint whose proof states a line the loaded steppers don't resolve.
 */
import { VERDICT, verdictOf, type TVerdict } from "../../domains/protocol.js";
import { phraseParts } from "../../steps/domains/phrase.js";
import type { TFeatureStep, TWaypointRule } from "../../steps/domains/stepper.js";
import { findFeatureStepsFromStatement, UNRESOLVED_STEP } from "./resolver.js";
import { proveStatements, type DispatchContext } from "./step-dispatch.js";

/** A waypoint's verdict, and why where it isn't proved. */
export type TWaypointVerdict = { verdict: TVerdict; why?: string };

/** Proves the proof of `rule` under `parent`, in the context `ctx` dispatches in, and returns its verdict and why. */
export async function proveWaypoint(ctx: DispatchContext, parent: TFeatureStep, rule: TWaypointRule): Promise<TWaypointVerdict> {
	const slots = phraseParts(rule.pattern).map(({ name }) => name);
	if (slots.length > 0) return { verdict: VERDICT.unknown, why: `the waypoint takes ${slots.join(", ")}, so it is proved where a line binds them` };
	if (rule.proof.length === 0) return { verdict: VERDICT.unknown, why: "the waypoint states a wayfare alone, so its verdict is read where it runs" };
	const proof = rule.proof.flatMap((line) => findFeatureStepsFromStatement(line.in, ctx.steppers, ctx.world, line.source.path, [0]));
	// A line the loaded steppers don't resolve leaves the waypoint open here, and a config that loads its stepper proves it.
	const unresolved = proof.find(({ action }) => action.stepperName === UNRESOLVED_STEP.stepperName);
	if (unresolved !== undefined) return { verdict: VERDICT.unknown, why: `the steppers loaded here don't resolve \`${unresolved.in}\`` };
	const proved = await proveStatements(ctx, parent, proof);
	return proved.ok ? { verdict: VERDICT.proved } : { verdict: verdictOf(proved), why: proved.errorMessage };
}
