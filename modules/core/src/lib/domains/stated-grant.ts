/** What a grant to an agent states, as its signed document reads: a view, a page and an instance read one grant alike. */
import { delegatedActions, mayCall, type TAction, type TDelegation } from "./actions.js";
import { isUseCaveat, restatedCaveatsOf, useLimitsOf, type TUseLimits } from "./caveats.js";

/** What one grant states: its id, its actions at its target, when it ends, and the steps and the wholes that limit its use. */
export type TStatedGrant = TUseLimits & { readonly id: string; readonly actions: readonly TAction[]; readonly target: string; readonly expires: string };

/** Returns what the signed delegation `delegation` states. A delegation restates each limit of its parent, so its own caveats hold them all. */
export const statedGrant = (delegation: TDelegation): TStatedGrant => ({
	id: String(delegation.id),
	actions: delegatedActions(delegation),
	target: String(delegation.invocationTarget),
	expires: String(delegation.expires),
	...useLimitsOf(restatedCaveatsOf(delegation).filter(isUseCaveat)),
});

/** Whether a use that is part of `wholes`, each by its address, is within the scope of a grant that states `partOf`. */
export const isUseWithin = ({ partOf = [] }: TUseLimits, wholes: readonly string[]): boolean => partOf.every((whole) => wholes.includes(whole));

/** Whether `grant` allows each of `actions` at `target`, for the step `step`, or for each step where none is named. */
export const grantAllows = (
	{ actions: held, steps, target: at }: TStatedGrant,
	{ actions, target, step }: { actions: readonly TAction[]; target: string; step?: string },
): boolean => at === target && (steps === undefined || (step !== undefined && steps.includes(step))) && actions.every((action) => mayCall([...held], { capability: action }));
