/**
 * The capability verifier of a server's requests. A request that presents proof is verified as a whole through
 * actuality's authority, since a signed request's proof covers its method, its address and its body's digest. Other
 * packages read it as `@haibun/web-server-hono/capability-auth.js`.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { authorityRefusal, callRefused, REFUSED_INVOCATION, type TRpcRefusal } from "@haibun/core/lib/rpc-wire.js";
import { sentByAnotherSite } from "@haibun/core/lib/request-context.js";
import type { TRuntime } from "@haibun/core/lib/world.js";
import { ActionSchema, actionsWithin, audienceFields, capabilityAllows, mayCall, mayReadAt, readAction } from "@haibun/core/lib/domains/actions.js";
import { refusal } from "@haibun/core/lib/steps/pipelines/gate.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { getAuthority } from "@haibun/core/lib/domains/session-authority.js";
import { OPENING_REQUEST, provesDelegation, type TAuthorityEvidence, type TVerdict } from "@haibun/core/lib/domains/authority-types.js";
import type { TCausedRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { isStoreClosing } from "@haibun/core/lib/domains/store-closing.js";
import { carriedSignature, SIGNATURE_HEADER } from "@haibun/core/lib/domains/signature-header.js";
import { ORIGIN_HEADER } from "@haibun/core/lib/request-context.js";
import { PRESENTED_ASSERTION_HEADER, PRESENTED_AUTHORITY_HEADER } from "../domains/web-server.js";
import type { Context, TAuthorizedRequest, TCapabilityVerifier, TLapsing, TRequestAuthority, TRequestHeaders, TServed } from "../ports.js";
import { recordsFields } from "@haibun/core/lib/domains/readable.js";

/** The headers a trusted proxy that re-addresses a request states the address its caller actually used with: the address,
 * and its HMAC under the deployment's shared secret, which the deployment and the proxy hold. */
const ORIGINAL_URL_HEADER = "x-original-url";
const ORIGINAL_URL_SIGNATURE_HEADER = "x-original-url-sig";

/**
 * What the caller of a request may do: the actions this deployment allows without a delegation, which form an empty list
 * unless it states otherwise, and the one action its proof invokes, which the verifier registered to read that proof
 * determines. ZCAP-LD authorizes an invocation for the action it names; the chain it presents states what its caller
 * holds, which bounds what the call reads and is shown and doesn't authorize another call.
 *
 * A proof also states who made it: what is done under a proof is done by whoever proved it, so a record of the doing can
 * name them rather than the process that carried it out.
 */

/** The form of an HMAC of the SHA-256 of the attested address, as the proxy writes it in lower or upper hexadecimal. */
const SIGNATURE_FORM = /^[0-9a-f]{64}$/i;

/** The refusal for an original-URL signature sent without the address it signs. */
export const SIGNATURE_WITHOUT_ADDRESS = "the request has an original-URL signature but not the address that the signature covers";
/** The refusal for an original-URL signature that isn't a hexadecimal HMAC digest. */
export const SIGNATURE_NOT_DIGEST = "the original-URL signature isn't a hexadecimal HMAC digest";
/** The refusal for an original-URL signature that doesn't match the address under the deployment's secret. */
export const SIGNATURE_MISMATCH = "the original-URL signature doesn't match the address under this deployment's secret";
/** The refusal for a request that presents a proof of authority while no verifier is registered to check it. */
export const NO_PROOF_VERIFIER = "the request presents a proof of authority, but no verifier is registered to check it";
/** The refusal for a request that presents authority while this instance's store closes, which verifies no authority. */
export const STORE_CLOSING_REFUSAL = "this instance is stopping, so its store is closed and it verifies no request's authority: send the request again once the instance serves";
/** The refusal for presented authority that failed verification, naming the verifier's reason. */
export const authorityFailedVerification = (reason: string): string => `the presented authority failed verification: ${reason}`;

/** The address a request's proof covers. A trusted proxy that re-addresses a request to reach this server attests the
 * address the caller actually used under the deployment's shared secret, so a proof that covers the caller's address
 * verifies against it rather than the address the proxy forwarded. The server checks an attestation only where the
 * deployment shares the secret it was made under: a header that arrives without a configured secret fails the request
 * rather than being ignored, and an attestation that fails to verify fails the request rather than falling back to the
 * forwarded address. Without those headers, the forwarded address stands, and the caller reached this address. */
function addressCoveredByProof(headers: TRequestHeaders, secret: string | undefined, forwarded: string): { url: string } | { error: string } {
	const original = headerOf(headers, ORIGINAL_URL_HEADER);
	const signature = headerOf(headers, ORIGINAL_URL_SIGNATURE_HEADER);
	if (original === undefined && signature === undefined) return { url: forwarded };
	if (secret === undefined) return { error: "the request has an original-URL header, but this server has no original-URL secret configured to check it with" };
	if (original === undefined) return { error: SIGNATURE_WITHOUT_ADDRESS };
	if (signature === undefined || !URL.canParse(original)) return { error: "the request's original-URL header has no signature with it, or the address in it isn't a URL" };
	if (!SIGNATURE_FORM.test(signature)) return { error: SIGNATURE_NOT_DIGEST };
	const expected = createHmac("sha256", secret).update(original).digest();
	const given = Buffer.from(signature, "hex");
	if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { error: SIGNATURE_MISMATCH };
	return { url: original };
}

/** The methods of a request that retrieves a resource (RFC 9110, sections 9.3.1 and 9.3.2). */
const RETRIEVES: readonly (string | undefined)[] = ["GET", "HEAD"];

/** Returns what a request that a page of another site caused is allowed: the unrestricted read, where the request retrieves a resource and the
 *  deployment allows that read without a delegation. */
const allowedToAnotherSite = (method: string | undefined, allowedWithoutDelegation: readonly string[]): string[] =>
	RETRIEVES.includes(method) && mayReadAt([...allowedWithoutDelegation], Access.unrestricted, undefined, () => false) ? [readAction(Access.unrestricted)] : [];

/** The verdict on what a request presents, as the evidence `evidenceAt` makes of the address its proof covers, or why it can't be verified. */
async function presentedVerdict(
	request: TAuthorizedRequest & { headers: TRequestHeaders },
	runtime: TRuntime,
	originalUrlSecret: string | undefined,
	evidenceAt: (request: { method: string; url: string; headers: TRequestHeaders }) => TAuthorityEvidence,
): Promise<{ verdict: TVerdict; method: string; url: string } | { refused: string }> {
	const authority = getAuthority(runtime);
	if (!authority?.hasVerifier()) return { refused: NO_PROOF_VERIFIER };
	const { method, headers } = request;
	if (!method || !request.url) return { refused: "the request presents a proof of authority, but lacks the method and address that the proof must cover" };
	// The proof covers the address the caller used, which a re-addressing proxy attests; what the proxy forwarded is
	// what this server routes, not what the proof binds.
	const covered = addressCoveredByProof(headers, originalUrlSecret, request.url);
	if ("error" in covered) return { refused: covered.error };
	const { url } = covered;
	// A verifier reads the records of the chain, so a store that closes under it refuses the read, which states the instance's stop and no verdict.
	try {
		return { verdict: await authority.verifyEvidence(evidenceAt({ method, url, headers })), method, url };
	} catch (err) {
		if (!isStoreClosing(err)) throw err;
		return { refused: STORE_CLOSING_REFUSAL };
	}
}

/** A presented proof that failed: why, with the cause and the remedy where its verifier states them as data. */
type TFailedProof = { refused: string; cause?: TCausedRefusal };

/** Returns what a verdict that refuses a proof states of it. */
const failedProof = (verdict: Extract<TVerdict, { ok: false }>): TFailedProof => ({
	refused: authorityFailedVerification(verdict.error),
	...("refused" in verdict ? { cause: { refused: verdict.refused, remedy: verdict.remedy } } : {}),
});

/** The refusal of a request for `requested`, a method or a path, whose proof failed: the cause and the remedy that its verifier states, or else why it failed, with the remedy that reads again what
 *  the key holds. Every transport and route refuses a failed proof with it. */
export const proofRefusal = (requested: string, { refused, cause }: TFailedProof): TRpcRefusal =>
	cause === undefined ? authorityRefusal(`${requested}: ${refused}`) : callRefused(requested, cause.refused, cause.remedy);

/** The response that refuses a request whose body is past what an unproved caller may send, where the proof its headers present doesn't
 *  verify, or undefined where it does. The body isn't read, and the request is verified whole as its route reads it. */
export async function largeBodyRefusal(c: Context, runtime: TRuntime, { originalUrlSecret }: TServed): Promise<Response | undefined> {
	const request = { method: c.req.method, url: c.req.url, headers: c.req.header() };
	const presented = await presentedVerdict(request, runtime, originalUrlSecret, (opening) => ({ kind: OPENING_REQUEST, ...opening }));
	const failed = "refused" in presented ? presented : presented.verdict.ok ? undefined : failedProof(presented.verdict);
	return failed === undefined ? undefined : refuseInvocation(c, proofRefusal(c.req.path, failed));
}

export async function grantedCapabilityForRequest(request: TAuthorizedRequest | undefined, runtime: TRuntime, served: TServed): Promise<TRequestAuthority> {
	const { allowedWithoutDelegation, withdrawn, origins, originalUrlSecret } = served;
	// What is allowed without a delegation is allowed to a caller. A page of another site sending a request through a
	// reader's browser isn't that caller, and it can't present a proof, so it is allowed the unrestricted read alone, and only for a GET or a HEAD.
	// C-DECISION: another site's page may load what this deployment lets everyone read, such as an image of a published site. The page can't
	// read the response's text. It can tell whether an unrestricted file loads, which a request of its own server shows too, or, for an instance only a
	// reader's own network reaches, which that reader's browser alone shows.
	const headers = request?.headers;
	if (headers === undefined || headerOf(headers, PRESENTED_AUTHORITY_HEADER) === undefined) {
		const allowed = sentByAnotherSite(headers, origins) ? allowedToAnotherSite(request?.method, allowedWithoutDelegation) : [...allowedWithoutDelegation];
		return { allowedAction: allowed, held: allowed, ...(allowed.length === 0 ? {} : { untilWithdrawn: withdrawn }) };
	}
	const { body } = request ?? {};
	const presented = await presentedVerdict({ ...request, headers }, runtime, originalUrlSecret, (opening) => ({ kind: "request", ...opening, body }));
	if ("refused" in presented) return { allowedAction: [], held: [], refused: presented.refused };
	const { verdict, method, url } = presented;
	if (!verdict.ok) return { allowedAction: [], held: [], ...failedProof(verdict) };
	if (!verdict.invoked) return { allowedAction: [], held: [], refused: "the request's proof verified, but it doesn't name the action it invokes" };
	// X-DECISION: the request an attestation stores as its proof keeps only the headers its signature covers, so a proxy's Authorization,
	// a cookie or another credential that admitted the request isn't written to a record a reader of the change request reads.
	const signedRequest = { method, url, headers: signedHeadersOf(headers), ...(body === undefined ? {} : { body }) };
	return {
		signedRequest,
		// X-DECISION: zcap-LD has a holder invoke an action its capability lists, by its exact text, and the capability's held actions can be
		// fewer: a request that invokes `Area:*` under a capability that holds one action of the area is allowed that action alone. The
		// authority refused the request where the invoked action allows no held action (`statingActions`).
		allowedAction: [...allowedWithoutDelegation, ...actionsWithin([verdict.invoked], verdict.allowedAction)],
		held: [...allowedWithoutDelegation, ...verdict.allowedAction],
		principal: verdict.principal,
		restsOn: verdict.restsOn,
		...(allowedWithoutDelegation.every((action) => mayCall(verdict.allowedAction, { capability: ActionSchema.parse(action) })) ? {} : { untilWithdrawn: withdrawn }),
		...(verdict.caveats === undefined ? {} : { caveats: verdict.caveats }),
		// A capability over one audience confines its holder's reads to that audience on every path.
		...audienceFields(verdict.audience),
		// A capability over one record confines its holder's confidential reads to that record and what it owns on every path.
		...recordsFields(verdict.records),
	};
}

/**
 * Who a refusal names the lacked action to: a caller whose proof holds a delegation, which can request what it lacks from
 * its delegator. A key holds the read of its own delegations without being delegated anything, so a caller holding only
 * that and what every caller holds receives the refusal of a caller without a proof, and a refusal doesn't map
 * actuality for it.
 */
export function delegateOf({ held, principal }: Pick<TRequestAuthority, "held" | "principal">, served: TServed): string | undefined {
	return provesDelegation(held, served.allowedWithoutDelegation) ? principal : undefined;
}

/** The response to a request whose caller is refused before its route or its call runs. */
export const refuseInvocation = (c: Context, refused: TRpcRefusal): Response => c.json(refused, REFUSED_INVOCATION);

/** The refusal of a request at `path` whose authority doesn't allow the route's action. */
type TLacking = (path: string, authority: TRequestAuthority) => TRpcRefusal;

/** The refusal of a route that requires `action`, which names the action to a caller whose proof holds a delegation. */
const lackingAction =
	(action: string, served: TServed): TLacking =>
	(path, authority) =>
		refusal(path, action, { delegate: delegateOf(authority, served), restsOn: authority.restsOn });

/** A request's authority where it allows `action`, or else the response that refuses it, 403 whether its proof fails or its
 *  authority doesn't allow the action, each naming why: a failed proof as itself, and a lacked action as `lacking` states it. */
async function authorityElse(c: Context, action: string, runtime: TRuntime, served: TServed, lacking: TLacking): Promise<TRequestAuthority | Response> {
	const authority = await grantedCapabilityForRequest({ method: c.req.method, url: c.req.url, headers: c.req.header() }, runtime, served);
	if (authority.refused !== undefined) return refuseInvocation(c, proofRefusal(c.req.path, { ...authority, refused: authority.refused }));
	if (!capabilityAllows(authority.allowedAction, action)) return c.json(lacking(c.req.path, authority), REFUSED_INVOCATION);
	return authority;
}

/** A request's authority where it allows `action`, or else the response that refuses it, 403 whether its proof fails or its
 *  authority doesn't allow the action, each naming why. */
export const authorityAllowing = (c: Context, action: string, runtime: TRuntime, served: TServed): Promise<TRequestAuthority | Response> =>
	authorityElse(c, action, runtime, served, lackingAction(action, served));

/** A route's middleware that serves only a request whose authority allows `action`, and refuses another as `lacking` states. */
export const requiringElse =
	(action: string, runtime: TRuntime, served: TServed, lacking: TLacking): MiddlewareHandler =>
	async (c, next) => {
		const allowing = await authorityElse(c, action, runtime, served, lacking);
		if (allowing instanceof Response) return allowing;
		await next();
	};

/** A route's middleware that serves only a request whose authority allows `action`. */
export const requiring = (action: string, runtime: TRuntime, served: TServed): MiddlewareHandler => requiringElse(action, runtime, served, lackingAction(action, served));

/** Why a call held open ends where actuality no longer holds the authority that allowed it. */
export const AUTHORITY_GONE = "the authority this call was allowed under is no longer available, which happens when its feature ends";

/** Calls `end` with why once `lapsed` aborts, or at once where it has, until `signal` aborts. */
function endOn(lapsed: AbortSignal, signal: AbortSignal, end: (reason: string) => void): void {
	if (lapsed.aborted) return end(String(lapsed.reason));
	lapsed.addEventListener("abort", () => end(String(lapsed.reason)), { once: true, signal });
}

/**
 * Holds a call open only while the authority it was allowed under holds: `end` receives the reason once a capability its
 * proof rests on is revoked or expires, or once what every visitor may do is withdrawn from a call that rests on it, and watching stops when `signal` aborts. Actuality lets go of its authority as a feature ends, so a call allowed just before that ends
 * here, where its authority is gone.
 */
export function endWhenLapsed(runtime: TRuntime, { restsOn, untilWithdrawn }: TLapsing, signal: AbortSignal, end: (reason: string) => void): void {
	if (untilWithdrawn !== undefined) endOn(untilWithdrawn, signal, end);
	if (!restsOn) return;
	const authority = getAuthority(runtime);
	if (authority === undefined) return end(AUTHORITY_GONE);
	const held = authority.holdWhile(restsOn);
	signal.addEventListener("abort", held.release, { once: true });
	endOn(held.signal, signal, end);
}

/** The capability verifier of a server whose callers `served` states, through actuality's authority in `runtime`. */
export function capabilityVerifier(runtime: TRuntime, served: TServed): TCapabilityVerifier {
	return {
		authorityOf: (request) => grantedCapabilityForRequest(request, runtime, served),
		allowing: (c, action) => authorityAllowing(c, action, runtime, served),
		delegateOf: (authority) => delegateOf(authority, served),
		endWhenLapsed: (authority, signal, end) => endWhenLapsed(runtime, authority, signal, end),
	};
}

/** The parameter of a carried signature that names the headers it covers, separated by spaces (draft-cavage-http-signatures §2.1.3). */
const COVERED_PARAMETER = /(?:^|,)\s*headers="([^"]*)"/;

/** The headers of a signed request that its carried signature covers, with the signature, the headers that name the origin the
 *  request arrived on (`ORIGIN_HEADER`) and a person's assertion of the request, which binds the rest, so a request stored as a proof keeps what verifies it again and none of what admitted it to the
 *  site, such as a proxy's `Authorization` or a cookie. A signature that doesn't name its headers covers none (`(created)` alone). */
function signedHeadersOf(headers: TRequestHeaders): Record<string, string> {
	const signature = carriedSignature(headers);
	if (signature === undefined) return {};
	const named = (COVERED_PARAMETER.exec(signature)?.[1] ?? "").toLowerCase().split(/\s+/);
	const covered = new Set([SIGNATURE_HEADER, PRESENTED_ASSERTION_HEADER, ...Object.values(ORIGIN_HEADER), ...named]);
	return Object.fromEntries(Object.entries(headers).flatMap(([name, value]) => (value !== undefined && covered.has(name.toLowerCase()) ? [[name, value]] : [])));
}

/** The value of a header by its name, in any case. */
function headerOf(headers: TRequestHeaders, name: string): string | undefined {
	const wanted = name.toLowerCase();
	return Object.entries(headers).find(([key]) => key.toLowerCase() === wanted)?.[1];
}
