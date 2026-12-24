/**
 * The address of an artifact of actuality: on a served page, its address on actuality's artifact route; on a page opened as
 * a file, its path in the file's own directory, since the report is written into the feature's directory.
 */
import { artifactAddress } from "@haibun/core/lib/domains/run-artifact.js";
import { isWebAddress } from "@haibun/core/lib/domains/web-address.js";

/** An event's record of an artifact: its own URL, and its artifact path. */
export type TArtifactRecord = { url?: unknown; path?: unknown } & Record<string, unknown>;

/** Returns a record's address if it is a path or a web address, and undefined for any other scheme. A `javascript:`
 *  address runs in the page. A `data:` address holds a document the record wrote. */
const followable = (address: unknown): string | undefined => (typeof address === "string" && (!URL.canParse(address) || isWebAddress(address)) ? address : undefined);

/** Returns the address of one artifact from the event's record of it: its own URL, the address of its artifact path, or, on a page
 *  opened as a file, its path in the feature's directory, where a report is written. */
export function artifactAddressOf(artifact: TArtifactRecord, offline: boolean): string | undefined {
	const url = followable(artifact.url);
	const { path } = artifact;
	if (url !== undefined || typeof path !== "string") return url;
	// An artifact path starts with the directory of its actuality and the directory of its feature, and a report is a file of the second.
	return offline ? `./${path.split("/").slice(2).join("/")}` : artifactAddress(path);
}
