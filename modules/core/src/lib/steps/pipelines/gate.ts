/**
 * The gate of a call: it refuses a call whose caller doesn't hold each action a step requires, a read at the
 * step's level within the scope the call reads in among them, and a call of an action the quorum lists that isn't the invoked call of a change request granted for that action.
 * It checks an action that only a call's argument determines as it checks one the step states (`requireHeld`).
 * A refusal of a lacked action carries the request of that action as its remedy.
 */
import { VERDICT } from "../../domains/protocol.js";
import { confirmingOf, inCall, mayRun, underGrant, unreadIn, type TCallContext } from "../../domains/capability-context.js";
import { callRefused, CausedRefusal, lacksActionCallRefused, RefusedCall, REMEDY, unprovenRefusal, type TRpcRefusal } from "../../transport/domains/rpc-wire.js";
import { fieldRefusal, REFUSAL_CAUSE, type TAccessVerdict, type TCausedRefusal, type TFieldRefusal } from "../../domains/refusal-terms.js";
import { askedFor, grantOf } from "../../domains/held-delegations.js";
import { isRefusal } from "../../domains/util.js";
import { invokedOnly, type TDeclaredQuorum } from "../../domains/quorum.js";
import type { TRestsOn } from "../../domains/authority-types.js";
import { actionsRequired, capabilityAllows, delegatorAllowing, widening, type TAction, type TRequirements } from "../../domains/actions.js";
import { READ_FILES_ACTION, WRITE_FILES_ACTION } from "../../domains/storage-port.js";
import { SHOW_STEPS_METHOD } from "../domains/step-discovery.js";
import { nearest } from "../../domains/nearest-name.js";
import type { TWorld } from "../../actuality/domains/world.js";

/** A step, or a method of a served family, as the gate reads it: its method, which a refusal names, and what a call of it requires. */
type TGatedStep = { readonly method: string } & TRequirements;

/** Returns why `call` may not do what `action` names, or undefined where it may: its caller doesn't hold the action, or `quorum` lists it as one
 *  that runs only as an invoked change request's call, and the call isn't the invocation of a change request granted for that action. That refusal
 *  states the step that invokes a granted change request, and its remedy proposes the call as a change request. A caller that holds
 *  every action is refused too, so an owner doesn't run the action alone. An instance that doesn't declare a quorum lists no action. An action that a
 *  statement around the call states a person confirms (`confirming`) is held in the same way, and runs only where a person attests that change request. */
// C-DECISION: the quorum governs each action a call requires, so an action it lists doesn't run through a step that requires it beside its own,
// or through a step whose argument requires it.
function actionRefusal(action: TAction, call: TCallContext | undefined, quorum: TDeclaredQuorum | undefined): TCausedRefusal | undefined {
	if (!capabilityAllows(call?.held, action)) return widening(action);
	const confirmed = confirmingOf(call).includes(action);
	if (!confirmed && (quorum === undefined || !invokedOnly(quorum, action))) return undefined;
	const invoked = call?.invokedBy;
	if (invoked?.actions.includes(action) === true && (invoked.confirmed || !confirmed)) return undefined;
	// C-DECISION: an instance without a stepper that declares a quorum has no step that proposes a change, so nobody can confirm the action there. The call lacks it.
	if (quorum === undefined) return widening(action);
	return { refused: { cause: REFUSAL_CAUSE.uninvoked, requires: quorum.invokeStep }, remedy: { do: REMEDY.call, step: quorum.proposeStep } };
}

/** Returns the verdict of `step` called under `call`: each action it requires that the call doesn't hold, each that runs only as an invoked change request's call, and the read of what the step reads
 *  where the call's scope doesn't reach it. The gate decides by it, and a proof reads it as a premise, so a step is listed as one a caller may call by the decision that its call meets. */
// C-DECISION: the verdict leaves out the one action that a request from outside invokes, which bounds that request alone and not the calls that its caller makes next.
export function accessVerdict(step: TGatedStep, call: TCallContext | undefined, quorum: TDeclaredQuorum | undefined): TAccessVerdict {
	if (call?.grants === undefined) return verdictUnder(step, call, quorum);
	// A grant over a record allows the step on that record, so the step is one that the caller may call.
	const under = underGrant(call, grantOf(call.grants, step, () => true) ?? { lacks: askedFor(call.grants, step) });
	return isRefusal(under) ? { asked: step.method, lacks: [widening(step.capability)] } : verdictUnder(step, under, quorum);
}

/** Returns the verdict of `step` under what `call` holds now. */
function verdictUnder(step: TGatedStep, call: TCallContext | undefined, quorum: TDeclaredQuorum | undefined): TAccessVerdict {
	const required = actionsRequired(step).flatMap((action) => actionRefusal(action, call, quorum) ?? []);
	const unread = unreadIn(call, step);
	return { asked: step.method, lacks: unread === undefined ? required : [...required, widening(unread)] };
}

/** Refuses a call that its caller may not make, as `mayRun` determines, and then one whose verdict lacks a premise, under the quorum the instance declares. */
export function authorizeToolCapability(step: TGatedStep, call: TCallContext | undefined, quorum: TDeclaredQuorum | undefined): void {
	const lacked = mayRun(call, step);
	// U-DECISION: the refusal states the action the caller lacks as its cause; the actions the caller holds stay in the call's record.
	if (lacked) throw new RefusedCall(lacksActionCallRefused(step.method, lacked));
	const [first] = verdictUnder(step, call, quorum).lacks;
	if (first !== undefined) throw new RefusedCall(callRefused(step.method, first.refused, first.remedy));
}

/** The actions that only an argument of a call determines, which `requireHeld` checks. */
const ARGUMENT_ACTIONS = [READ_FILES_ACTION, WRITE_FILES_ACTION] as const;

/** Returns the refusal of the first of `actions`, which `field` states, that no call of `steps` requires, with the nearest action one requires, or undefined
 *  where each is required. The gate reads an action by its name, so it holds nothing by a name that no call requires. */
export function unrequiredRefusal(field: string, actions: readonly TAction[], steps: readonly TRequirements[]): TFieldRefusal | undefined {
	const required = new Set<TAction>([...steps.flatMap(actionsRequired), ...ARGUMENT_ACTIONS]);
	const unrequired = actions.find((action) => !required.has(action));
	return unrequired === undefined ? undefined : fieldRefusal(field, `no step requires ${unrequired}. The nearest action is ${nearest(unrequired, [...required])}.`);
}

/** Refuses the call in progress where it may not do what `action` names, which only some calls of a step require, as an argument of the
 *  call determines: a file of the host, or the address of an extension's page. A step every call of which requires the action
 *  states it in `alsoRequires`. Work outside every call is actuality's own. */
// C-DECISION: a granted change request runs the actions its step's definition states, which its attesters read, so where the quorum lists an action
// that only an argument determines, a call that requires it is refused as an invoked call too.
export function requireHeld({ runtime }: Pick<TWorld, "runtime">, action: (typeof ARGUMENT_ACTIONS)[number]): void {
	const call = inCall();
	const refusal = call === undefined ? undefined : actionRefusal(action, call, runtime.quorum);
	if (refusal !== undefined) throw new CausedRefusal(refusal.refused, refusal.remedy);
}

/** Returns the actions that only an argument determines which the call in progress may take under the quorum the instance declares, as `requireHeld` checks them. */
export const argumentActionsHeld = (quorum: TDeclaredQuorum | undefined): TAction[] => ARGUMENT_ACTIONS.filter((action) => actionRefusal(action, inCall(), quorum) === undefined);

/** A caller from outside actuality as its refusal reads it: `delegate`, the key it proved, where it proves a delegation of this instance, and
 *  the chain its proof rests on. */
export type TRefusedCaller = { delegate: string | undefined; restsOn?: Pick<TRestsOn, "delegators"> };

/**
 * The refusal that a caller from outside actuality receives. A caller that proved a key receives a refusal that names the
 * action the step requires, with the request of that action as its remedy and the key to request it from, or a refusal that
 * states that the step doesn't exist. A caller that didn't prove a key receives the proof it lacked, with proving a key as its
 * remedy. That refusal and its remedy are the same whether the step exists or not, so they don't reveal which steps actuality registers.
 */
// C-DECISION: the key a refusal names is one the caller's own signed delegation states, the nearest to it that may delegate the action, up to the
// key that signs under the root. The caller presented that key with its call, so the refusal discloses no key, person or record, and no read of a
// record decides it. A refusal that a running step returns names no key, since its action may be of another host, which no key of this chain delegates.
export function refusal(method: string, required: string | undefined, { delegate, restsOn }: TRefusedCaller): TRpcRefusal {
	// U-DECISION: an unproven caller's remedy is `prove-key`, a remedy without fields, rather than `request` without its
	// action: the remedy states the missing proof in system terms and doesn't hold a field that differs by method, so it preserves
	// anti-enumeration. Its detail (`remedySaid`) discloses why the refusal names only the proof.
	if (delegate === undefined) return unprovenRefusal(method);
	return required
		? lacksActionCallRefused(method, required, restsOn && delegatorAllowing(restsOn.delegators, required))
		: { error: `${method}: actuality doesn't register a step of this method`, remedy: { do: REMEDY.call, step: SHOW_STEPS_METHOD }, verdict: VERDICT.unknown };
}
