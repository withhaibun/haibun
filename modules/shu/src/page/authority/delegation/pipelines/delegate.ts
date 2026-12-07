/**
 * Signs a delegation the page gives from one it holds, which states what a turn the page sends may do. zcap-LD narrows a
 * delegation by the exact actions its parent lists, so for each requested action the page delegates the action of its own
 * delegation that allows it, and a delegation it gives expires at or before its parent's expiry. It states the kind of agent that
 * holds it, as its caller states it or passes on its parent's. Its id is the one its record's keys derive.
 */
import { documentActions, isWidening, narrowing, newProofNonce } from "@haibun/core/lib/domains/actions.js";
import { CausedRefusal } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { delegationIdOf } from "@haibun/core/lib/records/derivations/delegation-id.js";
import { holderCaveat, holderUnder, ZCAP_CAVEAT, type THolderStated } from "@haibun/core/lib/domains/caveats.js";
import { pageAuthority, pageSigner, type TAuthorityScope } from "../../pipelines/page-authority.js";
import type { TDelegationSigner } from "../ports.js";

/** What a delegation names: the key that receives it, the requested actions, its expiry, the address of its target, and the kind of agent
 *  that holds it. */
export type TDelegationTo = { controller: string; wanted: string[]; expires: string; target: string; holder: THolderStated };

/** Signs a delegation from the first delegation the page holds that allows each requested action at the target. Throws for
 *  a page that hasn't read its delegations, and where the page doesn't hold such a delegation. */
export async function delegateFromPage(scope: TAuthorityScope, signer: TDelegationSigner, to: TDelegationTo): Promise<Record<string, unknown>> {
	const authority = pageAuthority(scope);
	const key = pageSigner(scope);
	if (authority === undefined || key === undefined) throw new Error("a page delegates once it has read what it holds, and this one hasn't");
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
		[ZCAP_CAVEAT]: [holderCaveat(holderUnder(parent, to.holder))],
	};
	const nonce = newProofNonce();
	return await signer.sign({ id: delegationIdOf(delegation, allowedAction, key.controller, nonce), ...delegation }, parent, key, nonce);
}
