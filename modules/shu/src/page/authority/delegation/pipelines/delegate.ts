/**
 * Signs a delegation the page gives from one it holds, which states what a turn the page sends may do. zcap-LD narrows a
 * delegation by the exact actions its parent lists, so for each requested action the page delegates the action of its own
 * delegation that allows it, with a caveat of the requested actions where it holds less than it lists (`narrowing`), and a delegation it
 * gives expires at or before its parent's expiry. It states that a software agent holds it,
 * since only a verified passkey assertion states a person, and restates each caveat of its parent. Its id is the one its record's identity gives.
 * The page also signs a delegation an instance doesn't sign, since the page's key controls its parent (a delegate remedy).
 */
import { documentActions, isWidening, listedActions, narrowing, newProofNonce, type TDelegation } from "@haibun/core/lib/domains/actions.js";
import { refusalError, CausedRefusal, type TDelegate, type TSign } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE, REMEDY } from "@haibun/core/lib/domains/refusal-terms.js";
import { delegationIdOf, type TDelegated } from "@haibun/core/lib/records/derivations/delegation-id.js";
import { HOLDER_KIND, holderCaveat, restatedCaveatsOf, type TUseCaveat } from "@haibun/core/lib/domains/caveats.js";
import { pageAuthority, pageAuthorityReady, pageSigner, type TAuthorityScope } from "../../pipelines/page-authority.js";
import type { TSigningKey } from "../../ports.js";
import type { TDelegationSigner } from "../ports.js";

/** What a delegation names: the key that receives it, the requested actions, the address of its target, its expiry, without which it ends with its parent, and what limits its use, where something does. */
export type TDelegationTo = { controller: string; wanted: string[]; expires?: string; target: string; limits?: readonly TUseCaveat[] };

/** The field of a delegation that names the key that controls it. */
const CONTROLLER_FIELD = "controller";
/** The field of a credential that names the key that issues it. */
const ISSUER_FIELD = "issuer";

/** The delegations and credentials the page's key signs, from what the page's authority holds. */
export class PageDelegation {
	constructor(
		private readonly scope: TAuthorityScope,
		private readonly signer: TDelegationSigner,
	) {}

	/** Signs a delegation from the first delegation the page holds that allows each requested action at the target. Throws for
	 *  a page that hasn't read its delegations, and where the page doesn't hold such a delegation. */
	async delegate(to: TDelegationTo): Promise<Record<string, unknown>> {
		const authority = pageAuthority(this.scope);
		const key = pageSigner(this.scope);
		if (authority === undefined || key === undefined) throw new Error("the page can't delegate yet because it hasn't finished reading its own key and delegations");
		// X-DECISION: the authority area also runs in the browser extension's worker, which doesn't load the page's root or its
		// clock (`pageClock`, which reads a window), so the time a delegation is read at is the runtime's own `Date.now()`.
		const narrowed = narrowing(authority.delegations, { ...to, now: Date.now() });
		if (isWidening(narrowed)) throw refusalError(narrowed);
		const { parent, expires } = narrowed;
		const delegation = {
			controller: to.controller,
			parentCapability: String(parent.id),
			invocationTarget: to.target,
			expires,
			...documentActions(narrowed, [...restatedCaveatsOf(parent), ...(to.limits ?? []), holderCaveat(HOLDER_KIND.agent)]),
		};
		return await this.signedBy(key, parent, delegation, narrowed.allowedAction);
	}

	/** When a delegation of `wanted` at `target` that states no expiry would end, or undefined where the page can't give it. */
	endsOf({ wanted, target }: Pick<TDelegationTo, "wanted" | "target">): string | undefined {
		const narrowed = narrowing(pageAuthority(this.scope)?.delegations ?? [], { wanted, target, now: Date.now() });
		return isWidening(narrowed) ? undefined : narrowed.expires;
	}

	/** Signs the delegation a delegate remedy states as a child of its parent with the page's key, as zcap-LD has a capability's controller sign
	 *  each delegation from it. Refuses a parent the page's key doesn't control, naming both keys, and throws for a page that hasn't read what it
	 *  holds. */
	async signRemedied({ parent, delegation }: TDelegate): Promise<Record<string, unknown>> {
		const key = await this.readKey("delegation");
		if (parent.controller !== key.controller)
			throw new CausedRefusal(
				{ cause: REFUSAL_CAUSE.mismatch, field: CONTROLLER_FIELD, expected: parent.controller, stated: key.controller },
				{ do: REMEDY.edit, field: CONTROLLER_FIELD },
			);
		const child = { ...delegation, parentCapability: parent.id };
		return await this.signedBy(key, parent, child, listedActions(child));
	}

	/** Signs the credential a sign remedy states as an assertion of its issuer with the page's key, its proof stating the remedy's nonce. Refuses an issuer
	 *  that isn't the page's key, naming both keys, and throws for a page that hasn't read what it holds. */
	async signIssuance({ credential, nonce }: TSign): Promise<Record<string, unknown>> {
		const key = await this.readKey("credential");
		if (credential.issuer !== key.controller)
			throw new CausedRefusal(
				{ cause: REFUSAL_CAUSE.mismatch, field: ISSUER_FIELD, expected: key.controller, stated: credential.issuer },
				{ do: REMEDY.edit, field: ISSUER_FIELD },
			);
		return await this.signer.signCredential(credential, key, nonce);
	}

	/** The page's key, once the page has read what it holds, to sign what `signs` names. Throws for a page that hasn't read it. */
	private async readKey(signs: "delegation" | "credential"): Promise<TSigningKey> {
		await pageAuthorityReady(this.scope);
		const key = pageSigner(this.scope);
		if (key === undefined) throw new Error(`the page can't sign the ${signs} because it hasn't read its own key and delegations`);
		return key;
	}

	/** Returns `delegation`, which lists `allowedAction`, signed by `key` as a child of `parent`, stating the id its record's identity gives from
	 *  its terms, its signer and the nonce its proof states. */
	private async signedBy(key: TSigningKey, parent: TDelegation, delegation: TDelegated, allowedAction: readonly string[]): Promise<Record<string, unknown>> {
		const nonce = newProofNonce();
		return await this.signer.sign({ id: delegationIdOf(delegation, allowedAction, key.controller, nonce), ...delegation }, parent, key, nonce);
	}
}
