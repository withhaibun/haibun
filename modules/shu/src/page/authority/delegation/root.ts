/**
 * The composition root of the delegations the page gives. It holds the delegation signer, whose JSON-LD signature suite the
 * browser extension's background worker doesn't load, so it is apart from the authority area's root. The suite loads at the
 * page's first delegation, since a reader rarely delegates and the suite is a sixth of the page's bundle.
 */
import { pagePinned } from "../../adapters/page-held.js";
import { loadedOnFirstUse } from "../../adapters/loaded-on-first-use.js";
import type { TDelegationSigner } from "./ports.js";

const DELEGATIONS_KEY = "__SHU_DELEGATION_SIGNER__";

declare global {
	interface TShuPageValues {
		[DELEGATIONS_KEY]: TDelegationSigner;
	}
}

/** A signer that loads the signature suite at its first signature, and signs each delegation with it. */
function signerLoadedOnFirstUse(): TDelegationSigner {
	const signer = loadedOnFirstUse(() => import("./adapters/zcap-signer.js").then(({ zcapDelegationSigner }) => zcapDelegationSigner()));
	return {
		sign: async (document, parent, key, nonce) => (await signer()).sign(document, parent, key, nonce),
		signCredential: async (credential, key, nonce) => (await signer()).signCredential(credential, key, nonce),
	};
}

/** Returns the page's delegation signer. */
export const pageDelegationSigner = (): TDelegationSigner => pagePinned(DELEGATIONS_KEY, signerLoadedOnFirstUse);
