/**
 * The time a step that waits for an event (`waitsForEvent`) may wait: until the deadline of the `until` around its call, which the
 * call's context holds. A call of such a step without a deadline is refused before it waits.
 */
import type { TWorld } from "../../actuality/domains/world.js";
import { callDeadline } from "../../domains/capability-context.js";
import { withoutLimit } from "../derivations/event-wait.js";

/** The length of time, in milliseconds, the call in force may still wait: until the deadline of the `until` around it. Throws the refusal
 *  where no `until` encloses the call, so a step that waits for an event doesn't wait without a limit. */
export function remainingWait(world: TWorld): number {
	const deadline = callDeadline();
	if (deadline === undefined) throw withoutLimit("the call");
	return Math.max(0, deadline - world.clock.now());
}
