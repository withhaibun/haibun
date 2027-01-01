/**
 * The gate of a feature's waypoints (the waypoint roadmap's L5). Before a feature's lines run, the proof of each waypoint it uses is read, where
 * the waypoint's rule is stated outside the feature and states no wayfare: nothing in the feature establishes it, so its verdict is the state of
 * something outside actuality. The gate lets the feature run on a proof that is proved alone: any other verdict fails the feature before its lines run, and an unknown
 * one whose service doesn't respond ends it untested, which a plan then states as skipped.
 */
import { VERDICT } from "../../domains/protocol.js";
import { phraseParts } from "../../steps/domains/phrase.js";
import { isUnresolved, type TAfterStepResult, type TFeatureStep, type TWaypointRule } from "../../steps/domains/stepper.js";
import { applied } from "../derivations/feature-waypoints.js";
import { proveWaypoint } from "./prove-waypoint.js";
import { heldToDomains } from "./resolver.js";
import type { DispatchContext } from "./step-dispatch.js";

/** The rules `steps` apply, each once, that the gate reads: stated outside any feature, without a wayfare and without arguments, with a proof to read. */
export const gatedRules = (steps: readonly TFeatureStep[]): TWaypointRule[] => {
	const found = new Map(applied(steps.filter(({ action }) => action.step.judges !== true)).applied.map(([, rule]) => [rule.outcome, rule]));
	return [...found.values()].filter((rule) => rule.scope === undefined && rule.wayfare.length === 0 && rule.proof.length > 0 && phraseParts(rule.pattern).length === 0);
};

/**
 * Proves each gated rule of the feature at `path` under `parent`, and returns the instruction that fails `parent` with the verdict of the first waypoint
 * that isn't proved. It doesn't read a waypoint whose proof states a line the loaded steppers don't resolve, which the feature's own lines state. Returns undefined where each it reads is proved.
 */
export async function gateOf(ctx: DispatchContext, parent: TFeatureStep, rules: readonly TWaypointRule[], path: string): Promise<TAfterStepResult | undefined> {
	for (const rule of rules.filter(({ proof }) => !heldToDomains(ctx.steppers, proof).some(isUnresolved))) {
		const proved = await proveWaypoint(ctx, parent, rule);
		if (proved.verdict !== VERDICT.proved) return { failed: `the waypoint "${rule.outcome}" is ${proved.verdict} before ${path} runs: ${proved.cause}`, verdict: proved.verdict };
	}
	return undefined;
}
