/** Reads the documents that standards publish, for the scripts that compare haibun's terms with them. */
import { readFile, writeFile } from "node:fs/promises";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { errorDetail } from "../domains/util.js";
import { endpointFetch } from "../transport/adapters/endpoint-fetch.js";

const ACCEPT = [MEDIA_TYPE.turtle, `${MEDIA_TYPE.jsonld};q=0.9`, "application/rdf+xml;q=0.8", "*/*;q=0.1"].join(", ");
/** How long a host has to respond with a document. */
const RESPONDS_WITHIN_MS = 30_000;
/** The most redirects that a published document's address is followed through. */
const MOST_REDIRECTS = 8;

/** Returns what an address serves, each address it redirects to requested as an endpoint of its own. */
async function served(address: string, redirects = MOST_REDIRECTS): Promise<Response> {
	const send = endpointFetch(address, "a published document");
	const response = await send(address, { headers: { accept: ACCEPT }, redirect: "manual", signal: AbortSignal.timeout(RESPONDS_WITHIN_MS) });
	const location = response.headers.get("location");
	if (location !== null && redirects > 0) return served(new URL(location, address).href, redirects - 1);
	if (!response.ok) throw new Error(`its host responded ${response.status} at ${address}`);
	return response;
}

/** Returns the text a published document's address serves, with its media type. */
export async function publishedDocument(address: string): Promise<{ text: string; mediaType: string }> {
	const response = await served(address);
	return { text: await response.text(), mediaType: String(response.headers.get("content-type")) };
}

/** Returns each of `addresses` that no host serves, with why. Each is requested once the one before it responded, so a host isn't sent many requests at once. */
export async function unservedPages(addresses: readonly string[]): Promise<string[]> {
	const unserved: string[] = [];
	for (const address of addresses)
		await served(address).then(
			(page) => page.body?.cancel(),
			(reason: unknown) => unserved.push(`${address} isn't served: ${errorDetail(reason)}`),
		);
	return unserved;
}

/** Rewrites the JSON file at `path` as `rewritten` returns it from what the file holds. */
export async function rewriteJson(path: string, rewritten: (held: unknown) => Promise<unknown>): Promise<void> {
	await writeFile(path, `${JSON.stringify(await rewritten(JSON.parse(await readFile(path, "utf-8"))), undefined, "\t")}\n`);
}
