/** The delegations the page gives, as the ask, the browser extension's panel and the step form sign them (`pipelines/delegate.ts`). */
import { authorityScope } from "../../root.js";
import { pageDelegationSigner } from "../root.js";
import { PageDelegation, type TDelegationTo } from "../pipelines/delegate.js";
import type { TDelegate, TSign } from "@haibun/core/lib/transport/domains/rpc-wire.js";

/** What the page's key signs, from the authority the page holds now. */
const pageDelegation = (): PageDelegation => new PageDelegation(authorityScope(), pageDelegationSigner());

/** Signs a delegation the page gives from one it holds. */
export const delegateFromPage = (to: TDelegationTo): Promise<Record<string, unknown>> => pageDelegation().delegate(to);

/** When a delegation the page gives ends where it states no expiry, or undefined where the page can't give it. */
export const delegationEndsFromPage = (to: Pick<TDelegationTo, "wanted" | "target">): string | undefined => pageDelegation().endsOf(to);

/** Signs the delegation a delegate remedy states, whose parent the page's key controls, with the page's key. */
export const signDelegationRemedy = (remedy: TDelegate): Promise<Record<string, unknown>> => pageDelegation().signRemedied(remedy);

/** Signs the credential a sign remedy states, whose issuer is the page's key, with the page's key. */
export const signCredentialRemedy = (remedy: TSign): Promise<Record<string, unknown>> => pageDelegation().signIssuance(remedy);
