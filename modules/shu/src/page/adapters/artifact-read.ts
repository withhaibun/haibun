/**
 * Reads an artifact from actuality's artifact route with the headers of the page's delegation, and returns an object URL of
 * its content, which a view shows. The read sends the site's sign-in, as an RPC call does, and ends at the call's time limit (review C15).
 */
import { getFromSite } from "@haibun/core/lib/transport/adapters/rpc-call.js";

export async function fetchArtifact(url: string, headers: Record<string, string>): Promise<string> {
	const response = await getFromSite(url, headers);
	if (!response.ok) throw new Error(`actuality refused its artifact ${url}: ${response.status} ${await response.text()}`);
	return URL.createObjectURL(await response.blob());
}
