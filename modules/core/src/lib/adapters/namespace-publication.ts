/** Writes the haibun namespace's files to a directory, and compares a file with the one published at its address, for the scripts that publish them. */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { endpointFetch } from "../transport/adapters/endpoint-fetch.js";
import { HAIBUN_NS } from "../domains/resource-identity.js";

/** Writes each file below `dir`, over one that is there. A file of a term that is no longer declared stays, since a published IRI keeps its page. */
export async function writeNamespaceFiles(dir: string, files: ReadonlyMap<string, string>): Promise<void> {
	for (const [name, text] of files) {
		const file = path.join(dir, name);
		await mkdir(path.dirname(file), { recursive: true });
		await writeFile(file, text);
	}
}

export const unpublishedSaid = (address: string, status: number): string => `${address} isn't published: its host responded ${status}.`;
export const publishedDiffersSaid = (address: string): string => `${address} differs from the context the types declare now. Publish the namespace's files again.`;

/** Returns why the JSON document published as `name` isn't the one `files` holds, or undefined where it is. */
export async function publishedDifference(
	files: ReadonlyMap<string, string>,
	name: string,
	fetchImpl: typeof fetch = endpointFetch(HAIBUN_NS, "the comparison of the published namespace"),
): Promise<string | undefined> {
	const address = `${HAIBUN_NS}${name}`;
	const generated = files.get(name);
	if (generated === undefined) throw new Error(`the generated files don't include ${name}`);
	const response = await fetchImpl(address, { headers: { accept: MEDIA_TYPE.jsonld } });
	if (!response.ok) return unpublishedSaid(address, response.status);
	return isDeepStrictEqual(await response.json(), JSON.parse(generated)) ? undefined : publishedDiffersSaid(address);
}
