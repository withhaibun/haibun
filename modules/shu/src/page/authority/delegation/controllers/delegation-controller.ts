/** The delegations the page gives, as the ask, the browser extension's panel and the step form sign them (`pipelines/delegate.ts`). */
import { authorityScope } from "../../root.js";
import { pageDelegationSigner } from "../root.js";
import { delegateFromPage as delegateIn, signRemedied, type TDelegationTo } from "../pipelines/delegate.js";
import type { TDelegate } from "@haibun/core/lib/transport/domains/rpc-wire.js";

/** Signs a delegation the page gives from one it holds. */
export const delegateFromPage = (to: TDelegationTo): Promise<Record<string, unknown>> => delegateIn(authorityScope(), pageDelegationSigner(), to);

/** Signs the delegation a delegate remedy states, whose parent the page's key controls, with the page's key. */
export const signDelegationRemedy = (remedy: TDelegate): Promise<Record<string, unknown>> => signRemedied(authorityScope(), pageDelegationSigner(), remedy);
