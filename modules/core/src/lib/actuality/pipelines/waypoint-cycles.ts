/**
 * The refusal of rules that state a cycle of waypoints, as they load: a waypoint whose proof or wayfare applies itself again,
 * directly or through other waypoints. The refusal carries the remedy that opens the source link of the first waypoint's declaration
 * that the declared sources of actuality's runtime link.
 */
import { RefusedCall } from "../../transport/domains/rpc-wire.js";
import type { TWaypointRule } from "../../steps/domains/stepper.js";
import type { TWorld } from "../domains/world.js";
import { waypointCycleRefusal, waypointCycles, type TLinkLine, type TResolveStatement } from "../derivations/feature-waypoints.js";

/** Links a line of a source file through the declared sources `world`'s runtime holds, or doesn't where it holds none. */
export const declaredLineLink =
	(world: TWorld): TLinkLine =>
	(line) =>
		world.runtime.declaredSources?.line(line);

// U-DECISION: the refusal is a RefusedCall, the error that carries a refusal and its remedy as data, so a step that saves a
// waypoint returns the remedy, and actuality's start states the remedy in words.
/** Throws the refused call of each cycle among `rules`, the rules of one scope, with each line resolved by `resolve`. A rule's line
 *  links its source where `world`'s runtime holds the declared sources. */
export function refuseWaypointCycles(rules: readonly TWaypointRule[], resolve: TResolveStatement, world: TWorld): void {
	const cycles = waypointCycles(rules, resolve);
	if (cycles.length > 0) throw new RefusedCall(waypointCycleRefusal(cycles, declaredLineLink(world)));
}
