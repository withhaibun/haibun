/**
 * HTTP sign-in at a server: Hono's basic and bearer middleware, which other packages mount as
 * `@haibun/web-server-hono/auth.js`, and the check that an address refuses a visitor that doesn't sign in.
 */
import { statedFetch } from "@haibun/core/lib/transport/adapters/endpoint-fetch.js";
import { OK, type TActionResult } from "@haibun/core/lib/domains/protocol.js";
import { RefusalError } from "@haibun/core/lib/domains/refusal-terms.js";
import { actionRefuted, actionUnresponsive, errorDetail } from "@haibun/core/lib/domains/util.js";
import type { TUnsignedRequest } from "../ports.js";

export { basicAuth } from "hono/basic-auth";
export { bearerAuth } from "hono/bearer-auth";

/** The remedy a failed check states where the address didn't respond, and where it responded without asking for a sign-in. */
export const CHECK_ITS_PROXY = "Check the address and that its proxy is running.";
export const SET_BASIC_AUTH = "Put basic auth on its proxy, or set the web server's BASIC_AUTH option.";
/** How long a check waits for the address's response, in milliseconds. */
export const SIGN_IN_CHECK_MS = 10_000;
/** The status a server returns to a request that doesn't sign in. */
export const ASKS_TO_SIGN_IN = 401;

/** Sends a request without a sign-in, which ends at the check's time limit, and doesn't follow a redirect, so the address's own response is read. */
export const unsignedRequest: TUnsignedRequest = (address) =>
	statedFetch(address, "the address a sign-in check states")(address, { redirect: "manual", signal: AbortSignal.timeout(SIGN_IN_CHECK_MS) });

/**
 * Checks that `address` requires a visitor to sign in: a request without a sign-in receives 401. An address that doesn't respond leaves it unknown.
 * The message states what was found and what to change, since a failed check stops the actuality that made it.
 */
export async function signInRequired(address: string, request: TUnsignedRequest): Promise<TActionResult> {
	let response: Response;
	try {
		response = await request(address);
	} catch (e) {
		if (e instanceof RefusalError) throw e;
		return actionUnresponsive(`Couldn't check that ${address} requires visitors to sign in: ${errorDetail(e)}. ${CHECK_ITS_PROXY}`);
	}
	await response.body?.cancel();
	if (response.status === ASKS_TO_SIGN_IN) return OK;
	return actionRefuted(`${address} returned ${response.status} without a sign-in; it must return ${ASKS_TO_SIGN_IN}. ${SET_BASIC_AUTH}`);
}
