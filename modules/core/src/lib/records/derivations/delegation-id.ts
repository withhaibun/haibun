/**
 * Derives the id a delegation's signer states: the id its record's identity gives from the fields a store holds of it, with the
 * actions it allows, which its signer states as its record states them, `EVERY_ACTION` among them where the document leaves out
 * `allowedAction`, and the nonce its proof states.
 */
import { CAPABILITY_IDENTITY, CAPABILITY_LABEL, type TDelegation } from "../../domains/actions.js";
import { derivedId } from "./record-id.js";

/** What a delegation's id is derived from: the document it states. */
export type TDelegated = TDelegation & { parentCapability: string; controller: string; invocationTarget: string; expires: string };

/** Returns the id of a delegation `delegator` signs with the proof nonce `nonce` from `parentCapability` to `controller` over
 *  `invocationTarget` until `expires`, allowing `allowedAction`. */
export const delegationIdOf = (delegation: TDelegated, allowedAction: readonly string[], delegator: string, nonce: string): string =>
	derivedId(CAPABILITY_LABEL, CAPABILITY_IDENTITY, { ...delegation, delegator, nonce, allowedAction: [...allowedAction] });
