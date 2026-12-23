/**
 * The gate of a feature's waypoints (the waypoint roadmap's L5). Before a feature's lines run, the proof of each waypoint it uses is read, where
 * the waypoint's rule is stated outside the feature and states no wayfare: nothing in the feature establishes it, so its verdict is the state of
 * something outside actuality. A proof that is refuted, or both proved and refuted, fails the feature before its lines run, and an unknown proof whose service doesn't respond ends
 * it untested, which a plan then states as skipped.
 */
import { VERDICT } from "../../domains/protocol.js";
import { phraseParts } from "../../steps/domains/phrase.js";
import type { TAfterStepResult, TFeatureStep, TWaypointRule } from "../../steps/domains/stepper.js";
import { applied } from "../derivations/feature-waypoints.js";
import { proveWaypoint } from "./prove-waypoint.js";
import type { DispatchContext } from "./step-dispatch.js";

/** The rules `steps` apply, each once, that the gate reads: stated outside any feature, without a wayfare and without arguments, with a proof to read. */
export const gatedRules = (steps: readonly TFeatureStep[]): TWaypointRule[] => {
	const found = new Map(applied(steps).applied.map(([, rule]) => [rule.outcome, rule]));
	return [...found.values()].filter((rule) => rule.scope === undefined && rule.wayfare.length === 0 && rule.proof.length > 0 && phraseParts(rule.pattern).length === 0);
};

/**
 * Proves each gated rule of the feature at `path` under `parent`, and returns the instruction that fails `parent` for the first waypoint that isn't
 * proved: refuted, a contradiction, or unknown where `untested` is true, a read beneath `parent` having a service that doesn't respond. Returns undefined where each is
 * proved, or unknown for another cause, such as a line the loaded steppers don't resolve, which the feature's own lines state.
 */
export async function gateOf(
	ctx: DispatchContext,
	parent: TFeatureStep,
	rules: readonly TWaypointRule[],
	path: string,
	untested: () => boolean,
): Promise<TAfterStepResult | undefined> {
	for (const rule of rules) {
		const proved = await proveWaypoint(ctx, parent, rule);
		if (proved.verdict === VERDICT.proved) continue;
		const failed = `the waypoint "${rule.outcome}" is ${proved.verdict} before ${path} runs: ${proved.cause}`;
		if (proved.verdict !== VERDICT.unknown) return { failed };
		if (untested()) return { failed, verdict: VERDICT.unknown };
	}
	return undefined;
}
