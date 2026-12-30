/**
 * The fetch of an endpoint: an address the deployment names, such as the port of an instance this process launched, or one a step's
 * argument states, such as a remote host a feature names. A composition root passes it to a client that sends requests, bound to the one
 * address the client reaches. A caller that sends one request and reads its response states the request's limits (`limitedRequest`).
 */
import { egress } from "../../adapters/egress-gate.js";
import { limitedBody } from "../../adapters/limited-body.js";
import { admitConnection } from "../../domains/capability-context.js";
import { endpointAt, type TRequestLimits } from "../../domains/egress.js";
import { RefusalError } from "../../domains/refusal-terms.js";

/** Throws the gate's refusal of a connection that `fetch` opened after its first, as it follows a redirect, which `fetch` states as the cause of an
 *  error of its own, and any other error as it is. */
const throwRefusal = (err: unknown): never => {
	throw err instanceof Error && err.cause instanceof RefusalError ? err.cause : err;
};

/** Returns a fetch bound to the endpoint at `address`, which `namedBy` names: each request leaves through that endpoint's exit, so a
 *  request to another host or port is refused. */
export function endpointFetch(address: string | URL, namedBy: string): typeof fetch {
	const destination = endpointAt(address, namedBy);
	return (input, init) => egress(destination, () => fetch(input, init).catch(throwRefusal));
}

/** Returns a fetch bound to the endpoint at `address`, which a step's argument states and `namedBy` names, where each caveat of the call in force
 *  admits a connection to it. */
// C-DECISION: a refusal names the address by what states it and not by its text, since an address may hold a user and password.
export function statedFetch(address: string | URL, namedBy: string): typeof fetch {
	admitConnection(namedBy, address);
	return endpointFetch(address, namedBy);
}

/** What a response states, and its body, or undefined for a body of more bytes than its request's limit. */
export type TLimitedResponse = Pick<Response, "ok" | "status" | "statusText" | "headers" | "url"> & { body: Uint8Array<ArrayBuffer> | undefined };

/** Sends one request through `send`, the fetch of its endpoint (`endpointFetch`, `statedFetch`), and returns the response with its body. The request and the
 *  read of its body end together at `withinMs`, so the other host doesn't bound either, and the read of a body ends at the first piece past `mostBytes`. */
export async function limitedRequest(
	send: typeof fetch,
	address: string | URL,
	request: Omit<RequestInit, "signal">,
	{ withinMs, mostBytes }: TRequestLimits,
): Promise<TLimitedResponse> {
	const response = await send(address, { ...request, signal: AbortSignal.timeout(withinMs) });
	const { ok, status, statusText, headers, url } = response;
	return { ok, status, statusText, headers, url, body: await limitedBody(response, mostBytes) };
}
