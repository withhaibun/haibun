/**
 * Reads an artifact from actuality's artifact route with the headers of the page's delegation, and returns an object URL of
 * its content, which a view shows. The read sends the site's sign-in, as an RPC call does, and ends at the call's time limit (review C15).
 */
import { CALL_TIMEOUT_MS } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import { WITH_THE_SITES_SIGN_IN } from "@haibun/core/lib/transport/domains/rpc-wire.js";

export async function fetchArtifact(url: string, headers: Record<string, string>): Promise<string> {
	const response = await fetch(url, { headers, credentials: WITH_THE_SITES_SIGN_IN, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
	if (!response.ok) throw new Error(`actuality refused its artifact ${url}: ${response.status} ${await response.text()}`);
	return URL.createObjectURL(await response.blob());
}
