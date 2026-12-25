/**
 * The principal is the identity that performs the current action, such as a note's author or an artifact's creator.
 * These functions read it from the active context, and callers don't pass it. The ZCAP and delegation layer
 * establishes it by running a statement under a call record that states the principal (`runInCall`). Core doesn't implement capability signing
 * or verification.
 */
import { proverOf, type TWorld } from "../actuality/domains/world.js";
import { attributedFor, inCall } from "../domains/capability-context.js";
import { activeSitePrincipal } from "../domains/host-id.js";
import { writerOf } from "../records/derivations/recall.js";

const PRINCIPAL = "principal";

/** Returns the principal this call acts as. A boundary sets it from the proof it verified, and a tick sets the
 *  principal that started its ticker. Otherwise returns the principal setPrincipal stored in the world, or undefined. A
 *  proof applies only to the call that carried it, so the async context scopes the principal to that call. */
function currentPrincipal(world: TWorld): string | undefined {
	const proven = inCall()?.principal;
	if (proven) return proven;
	const p = world.runtime.keys[PRINCIPAL];
	return typeof p === "string" && p.length > 0 ? p : undefined;
}

/** Returns the acting principal, else the site principal this instance acts as. A caller attributes a record it writes now to the returned principal. */
export function actingPrincipal(world: TWorld): string {
	return currentPrincipal(world) ?? activeSitePrincipal(world);
}

/** Returns the acting principal, and throws when one isn't established. An authored action requires an acting principal. */
export function requirePrincipal(world: TWorld): string {
	const p = currentPrincipal(world);
	if (!p)
		throw new Error(
			"no acting principal is set, and this action records who performed it. Run the action inside runInCall with a principal, or set a principal with setPrincipal.",
		);
	return p;
}

export function setPrincipal(world: TWorld, principal: string): void {
	world.runtime.keys[PRINCIPAL] = principal;
}

/** Returns the principal a write by the caller of this call is attributed to, as the store stamps a record's maker (`writerOf`): the key
 *  the caller proved, or the principal the instance acts as in its own call (`attributedFor`); undefined for a caller that didn't prove a key. */
export const writingPrincipal = (world: TWorld): string | undefined => writerOf(attributedFor(), () => actingPrincipal(world)).principal;

/** Returns the principal that performs the call in progress, which the record of each activity states (`prov:wasAssociatedWith`): the principal a write of the call is attributed to
 *  (`writingPrincipal`), and the instance itself for a caller that didn't prove a key. */
// C-DECISION: no key identifies an unproven caller, so the record of its step names the instance, which admitted the call and carried it out. The record's `allowedAction` states that the
// step wasn't the instance's own act, since a step of its own holds every action and states none.
export const performingPrincipal = (world: TWorld): string => writingPrincipal(world) ?? activeSitePrincipal(world);

/** Returns the actions of `listed` that the call in force holds, which the reasoner proves, so a statement that states them holds less than
 *  its caller and never more. A call that doesn't hold an action holds none of `listed`. */
export async function heldOfCall(world: TWorld, listed: readonly string[]): Promise<string[]> {
	const held = inCall()?.held;
	const beyond = await proverOf(world).exceeding({ actions: [...listed] }, { actions: held === undefined ? [] : [held].flat() });
	return listed.filter((action) => !beyond.some(({ value }) => value === action));
}
