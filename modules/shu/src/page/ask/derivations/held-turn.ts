/**
 * The delegations a page holds for the turns of one conversation, and whether the page sends them with the next question. A page opens a turn key
 * and signs its delegations to it once for a conversation, and each later question carries them while what they grant stays the same and
 * half the key's span remains, so a turn that starts late in the span still runs within it.
 */
import type { TGivenToTurn } from "./given-to-turn.js";

/** The delegations held for a conversation: the step that opened their key, the documents, what they give as the page named it, the actions the
 *  instance names for a turn, and the span of the key they name, from its opening to its expiry. */
export type THeldTurn = { method: string; delegations: readonly Record<string, unknown>[]; given: TGivenToTurn; turnActions: readonly string[]; opened: number; expires: number };

/** Whether two turns are given the same. */
const sameGiven = (one: TGivenToTurn, other: TGivenToTurn): boolean =>
	one.reads === other.reads && one.conversation === other.conversation && one.uses.join(" ") === other.uses.join(" ");

/** Whether the next question carries `held`: the step `method` opened its key, it gives what `given` states, and at `now`
 *  half its key's span remains. A conversation of another stepper opens its own key. */
export function heldTurnServes(held: THeldTurn, method: string, given: TGivenToTurn, now: number): boolean {
	return held.method === method && sameGiven(held.given, given) && held.expires - now >= (held.expires - held.opened) / 2;
}
