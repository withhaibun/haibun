/**
 * The gate of a call: it refuses a call whose caller doesn't hold each action a step requires, a read at the
 * step's level among them, and a call of an action the quorum lists that isn't the invoked call of a change request granted for that action.
 * A refusal of a lacked action carries the request of that action as its remedy.
 */
import { VERDICT } from "../../domains/protocol.js";
import { withinAccess, type AccessLevel } from "../../domains/resources.js";
import { mayRun, type TCallContext } from "../../domains/capability-context.js";
import { callRefused, lacksActionCallRefused, RefusedCall, REMEDY, unprovenRefusal, type TRpcRefusal } from "../../transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { invokedOnly, type TDeclaredQuorum } from "../../domains/quorum.js";
import type { TStepDescriptor } from "../domains/step-discovery.js";
import { actionsRequired, type TAction, type TRequirements } from "../../domains/actions.js";

/** A step as the gate reads it: its method, which a refusal names, and what a call of it requires. */
type TGatedStep = Pick<TStepDescriptor, "method"> & TRequirements;

/** Returns the refusal of a call of `step` that requires an action `quorum` lists as one that runs only as an invoked change request's call,
 *  where the call isn't the invocation of a change request granted for that action: it states the step that invokes a
 *  granted change request, and its remedy proposes the call as a change request. A caller that holds every action is refused too, so an
 *  owner doesn't run the action alone. Undefined where the call may run it, or the instance doesn't declare a quorum. */
// C-DECISION: the quorum governs each action a step requires, so an action it lists doesn't run through a step that requires it beside its own.
function invocationRefusal(step: TGatedStep, call: TCallContext | undefined, quorum: TDeclaredQuorum | undefined): TRpcRefusal | undefined {
	const uninvoked = (action: TAction) => quorum !== undefined && invokedOnly(quorum, action) && call?.invokedBy?.actions.includes(action) !== true;
	if (quorum === undefined || !actionsRequired(step).some(uninvoked)) return undefined;
	return callRefused(step.method, { cause: REFUSAL_CAUSE.uninvoked, requires: quorum.invokeStep }, { do: REMEDY.call, step: quorum.proposeStep });
}

/** Refuses a call that its caller may not make, as `mayRun` determines, and then a call `invocationRefusal` refuses under the quorum the
 *  instance declares. A call is also refused where the read in force is narrower than the step's `readsAt` level. A refusal of a lacked
 *  action carries the request of that action as its remedy. */
export function authorizeToolCapability(step: TGatedStep, call: TCallContext | undefined, readsIn: AccessLevel | undefined, quorum: TDeclaredQuorum | undefined): void {
	const lacked = mayRun(call, step);
	// U-DECISION: the refusal states the action the caller lacks as its cause; the actions the caller holds stay in the call's record.
	if (lacked) throw new RefusedCall(lacksActionCallRefused(step.method, lacked));
	const uninvoked = invocationRefusal(step, call, quorum);
	if (uninvoked !== undefined) throw new RefusedCall(uninvoked);
	if (step.readsAt && readsIn && !withinAccess(step.readsAt, readsIn)) throw new Error(readLevelRefusal(step.method, step.readsAt, readsIn));
}

/** Why a call is refused where its read is narrower than the step's read level: the step reads at `readsAt`, and the call reads at `readsIn`. */
export const readLevelRefusal = (method: string, readsAt: AccessLevel, readsIn: AccessLevel): string => `${method} reads at ${readsAt}, and this call reads at ${readsIn}`;

/**
 * The refusal that a caller from outside actuality receives. A caller that proved a key receives a refusal that names the
 * action the step requires, with the request of that action as its remedy, or a refusal that states that the step doesn't
 * exist. A caller that didn't prove a key receives the proof it lacked, with proving a key as its remedy. That refusal and its
 * remedy are the same whether the step exists or not, so they don't reveal which steps actuality registers.
 */
export function refusal(method: string, required: string | undefined, principal: string | undefined): TRpcRefusal {
	// U-DECISION: an unproven caller's remedy is `prove-key`, a remedy without fields, rather than `request` without its
	// action: the remedy states the missing proof in system terms and doesn't hold a field that differs by method, so it preserves
	// anti-enumeration. Its detail (`remedySaid`) discloses why the refusal names only the proof.
	if (!principal) return unprovenRefusal(method);
	return required
		? lacksActionCallRefused(method, required)
		: { error: `${method}: actuality doesn't register a step of this method; show steps lists the methods it registers`, verdict: VERDICT.refuted };
}
