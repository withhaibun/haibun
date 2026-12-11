/** The port of a delegation the page gives. */
import type { TDelegation } from "@haibun/core/lib/domains/actions.js";
import type { TSigningKey } from "../ports.js";

/** The signatures the page makes with its key: a delegation it gives from one it holds, and a credential it issues. */
export type TDelegationSigner = {
	/** Returns `document` signed by `key` as a delegation from `parent`, in the signature's context, its proof stating `nonce`. */
	sign(document: Record<string, unknown>, parent: TDelegation, key: TSigningKey, nonce: string): Promise<Record<string, unknown>>;
	/** Returns `credential` signed by `key` as an assertion of its issuer, its proof stating `nonce`, which covers the whole credential. */
	signCredential(credential: Record<string, unknown>, key: TSigningKey, nonce: string): Promise<Record<string, unknown>>;
};
