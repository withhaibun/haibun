/**
 * Where a signed request carries its HTTP Signature.
 *
 * The HTTP Signatures draft (draft-cavage-http-signatures §4) defines two carriers for one signature: the
 * `Authorization` header under the `Signature` scheme, and the `Signature` header. A request here carries it in
 * `Signature`. `Authorization` then stays with whatever admits a person to the site, such as a proxy's basic auth,
 * which refuses a request whose `Authorization` it doesn't recognize. The signature covers the same fields either way,
 * and it doesn't cover the header that carries it.
 */
type THeaders = Record<string, string | undefined>;

export const SIGNATURE_HEADER = "signature";
/** The header a request carries a person's assertion of the request in, whose challenge binds the whole signed request (WebAuthn Level 3
 *  `AuthenticationResponseJSON`), where a step requires the person's verification per call. A page sends it, and a server keeps it with
 *  the signed request it stores. */
export const PRESENTED_ASSERTION_HEADER = "webauthn-assertion";
const AUTHORIZATION_HEADER = "authorization";
export const SIGNATURE_SCHEME = "Signature ";

/** The refusal of signed headers that carry no Authorization value in the Signature scheme. */
export const NO_SIGNATURE_AUTHORIZATION = "the signed headers have no Authorization value that starts with the Signature scheme";

/** Signed headers as a request sends them: the signature a signing library wrote to `Authorization`, carried in `Signature`. */
export function carriedInSignature(signed: Record<string, string>): Record<string, string> {
	const { [AUTHORIZATION_HEADER]: authorization, ...rest } = signed;
	if (!authorization?.startsWith(SIGNATURE_SCHEME)) throw new Error(NO_SIGNATURE_AUTHORIZATION);
	return { ...rest, [SIGNATURE_HEADER]: authorization.slice(SIGNATURE_SCHEME.length) };
}

/** The signature a request carries, as its parameters, or undefined where it doesn't carry one. */
export function carriedSignature(headers: THeaders): string | undefined {
	return Object.entries(headers).find(([name]) => name.toLowerCase() === SIGNATURE_HEADER)?.[1];
}

/** A request's headers as a verifying library reads them, from `Authorization`: the carried signature in place of whatever
 *  `Authorization` the request arrived with, which was for the proxy. */
export function readFromAuthorization(headers: THeaders): THeaders {
	const signature = carriedSignature(headers);
	const rest = Object.fromEntries(Object.entries(headers).filter(([name]) => name.toLowerCase() !== AUTHORIZATION_HEADER && name.toLowerCase() !== SIGNATURE_HEADER));
	return signature === undefined ? rest : { ...rest, [AUTHORIZATION_HEADER]: `${SIGNATURE_SCHEME}${signature}` };
}
