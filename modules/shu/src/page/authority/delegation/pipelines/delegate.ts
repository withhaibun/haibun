/**
 * Signs a delegation the page gives from one it holds, which states what a turn the page sends may do. zcap-LD narrows a
 * delegation by the exact actions its parent lists, so for each requested action the page delegates the action of its own
 * delegation that allows it, and a delegation it gives expires at or before its parent's expiry. It states that a software agent holds it,
 * since only a verified passkey assertion states a person, and restates each caveat of its parent. Its id is the one its record's keys derive.
 * The page also signs a delegation an instance doesn't sign, since the page's key controls its parent (a delegate remedy).
 */
import { delegatedActions, documentActions, isWidening, narrowing, newProofNonce, type TDelegation } from "@haibun/core/lib/domains/actions.js";
import { CausedRefusal, type TDelegate, type TSign } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE, REMEDY } from "@haibun/core/lib/domains/refusal-terms.js";
import { delegationIdOf, type TDelegated } from "@haibun/core/lib/records/derivations/delegation-id.js";
import { HOLDER_KIND, holderCaveat, openingCaveatsOf, ZCAP_CAVEAT } from "@haibun/core/lib/domains/caveats.js";
import { pageAuthority, pageAuthorityReady, pageSigner, type TAuthorityScope } from "../../pipelines/page-authority.js";
import type { TSigningKey } from "../../ports.js";
import type { TDelegationSigner } from "../ports.js";

/** What a delegation names: the key that receives it, the requested actions, its expiry and the address of its target. */
export type TDelegationTo = { controller: string; wanted: string[]; expires: string; target: string };

/** Signs a delegation from the first delegation the page holds that allows each requested action at the target. Throws for
 *  a page that hasn't read its delegations, and where the page doesn't hold such a delegation. */
export async function delegateFromPage(scope: TAuthorityScope, signer: TDelegationSigner, to: TDelegationTo): Promise<Record<string, unknown>> {
	const authority = pageAuthority(scope);
	const key = pageSigner(scope);
	if (authority === undefined || key === undefined) throw new Error("the page can't delegate yet because it hasn't finished reading its own key and delegations");
	// X-DECISION: the authority area also runs in the browser extension's worker, which doesn't load the page's root or its
	// clock (`pageClock`, which reads a window), so the time a delegation is read at is the runtime's own `Date.now()`.
	const narrowed = narrowing(authority.delegations, { ...to, now: Date.now() });
	if (isWidening(narrowed)) throw new CausedRefusal(narrowed.refused, narrowed.remedy);
	const { parent, allowedAction, expires } = narrowed;
	const delegation = {
		controller: to.controller,
		parentCapability: String(parent.id),
		invocationTarget: String(parent.invocationTarget),
		...documentActions(allowedAction),
		expires,
		[ZCAP_CAVEAT]: [...openingCaveatsOf(parent), holderCaveat(HOLDER_KIND.agent)],
	};
	return await signedBy(signer, key, parent, delegation, allowedAction);
}

/** The field of a delegation that names the key that controls it. */
const CONTROLLER_FIELD = "controller";
/** The field of a credential that names the key that issues it. */
const ISSUER_FIELD = "issuer";

/** Signs the delegation a delegate remedy states as a child of its parent with the page's key, as zcap-LD has a capability's controller sign
 *  each delegation from it. Refuses a parent the page's key doesn't control, naming both keys, and throws for a page that hasn't read what it
 *  holds. */
export async function signRemedied(scope: TAuthorityScope, signer: TDelegationSigner, { parent, delegation }: TDelegate): Promise<Record<string, unknown>> {
	await pageAuthorityReady(scope);
	const key = pageSigner(scope);
	if (key === undefined) throw new Error("the page can't sign the delegation because it hasn't read its own key and delegations");
	if (parent.controller !== key.controller)
		throw new CausedRefusal(
			{ cause: REFUSAL_CAUSE.mismatch, field: CONTROLLER_FIELD, expected: parent.controller, stated: key.controller },
			{ do: REMEDY.edit, field: CONTROLLER_FIELD },
		);
	const child = { ...delegation, parentCapability: parent.id };
	return await signedBy(signer, key, parent, child, delegatedActions(child));
}

/** Signs the credential a sign remedy states as an assertion of its issuer with the page's key, its proof stating the remedy's nonce. Refuses an issuer
 *  that isn't the page's key, naming both keys, and throws for a page that hasn't read what it holds. */
export async function signIssuance(scope: TAuthorityScope, signer: TDelegationSigner, { credential, nonce }: TSign): Promise<Record<string, unknown>> {
	await pageAuthorityReady(scope);
	const key = pageSigner(scope);
	if (key === undefined) throw new Error("the page can't sign the credential because it hasn't read its own key and delegations");
	if (credential.issuer !== key.controller)
		throw new CausedRefusal({ cause: REFUSAL_CAUSE.mismatch, field: ISSUER_FIELD, expected: key.controller, stated: credential.issuer }, { do: REMEDY.edit, field: ISSUER_FIELD });
	return await signer.signCredential(credential, key, nonce);
}

/** Returns `delegation`, which allows `allowedAction`, signed by `key` as a child of `parent`, stating the id its record's keys derive from
 *  its terms, its signer and the nonce its proof states. */
async function signedBy(
	signer: TDelegationSigner,
	key: TSigningKey,
	parent: TDelegation,
	delegation: TDelegated,
	allowedAction: readonly string[],
): Promise<Record<string, unknown>> {
	const nonce = newProofNonce();
	return await signer.sign({ id: delegationIdOf(delegation, allowedAction, key.controller, nonce), ...delegation }, parent, key, nonce);
}
