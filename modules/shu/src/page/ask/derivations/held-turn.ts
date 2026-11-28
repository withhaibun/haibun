/**
 * The delegation a page holds for its turns, and whether the page sends it with the next question. A page opens a turn key
 * and signs a delegation to it once, and each later question carries that delegation while what it grants stays the same and
 * half the key's span remains, so a turn that starts late in the span still runs within it.
 */

/** A held delegation: the step that opened its key, the document, the actions it grants as the page named them, the actions the
 *  instance names for a turn, and the span of the key it names, from its opening to its expiry. */
export type THeldTurn = { method: string; delegation: Record<string, unknown>; wanted: readonly string[]; turnActions: readonly string[]; opened: number; expires: number };

/** The actions in the order a comparison reads them. */
const inOrder = (actions: readonly string[]): string => [...new Set(actions)].sort().join(" ");

/** Whether the next question carries `held`: the step `method` opened its key, it grants the actions `wanted` lists, and at `now`
 *  half its key's span remains. A conversation of another stepper opens its own key. */
export function heldTurnServes(held: THeldTurn, method: string, wanted: readonly string[], now: number): boolean {
	return held.method === method && inOrder(held.wanted) === inOrder(wanted) && held.expires - now >= (held.expires - held.opened) / 2;
}
