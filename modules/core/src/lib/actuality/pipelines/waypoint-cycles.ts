/**
 * The refusal of rules that state a cycle of waypoints, as they load: a waypoint whose proof or wayfare applies itself again,
 * directly or through other waypoints. The refusal carries the remedy that opens the first waypoint's declaration.
 */
import { RefusedCall } from "../../transport/domains/rpc-wire.js";
import type { TWaypointRule } from "../../steps/domains/stepper.js";
import type { TWorld } from "../domains/world.js";
import { waypointCycleRefusal, waypointCycles, type TResolveStatement } from "../derivations/feature-waypoints.js";

// U-DECISION: the refusal is a RefusedCall, the error that carries a refusal and its remedy as data, so a step that saves a
// waypoint returns the remedy, and actuality's start states the remedy in words.
/** Throws the refused call of each cycle among `rules`, the rules of one scope, with each line resolved by `resolve`. */
export function refuseWaypointCycles(rules: readonly TWaypointRule[], resolve: TResolveStatement, domains: TWorld["domains"]): void {
	const cycles = waypointCycles(rules, resolve, domains);
	if (cycles.length > 0) throw new RefusedCall(waypointCycleRefusal(cycles));
}
