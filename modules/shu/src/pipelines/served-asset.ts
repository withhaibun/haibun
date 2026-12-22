/** The response of a text a server serves under a tag of its content: a file of the page's build, the JSON-LD context, or a record in one of
 *  its formats. A request that states the present tag gets a 304, and another gets the text, gzipped where the request accepts gzip. */
import type { Context } from "@haibun/web-server-hono/defs.js";
import type { TServedAsset } from "../ports.js";

/** An Accept-Encoding header that accepts gzip. */
const GZIP = /\bgzip\b/;

/** What a cache keeps of a response: `revalidated` is kept and asked for again under its tag before each use, and `unkept` is kept by the
 *  reader who asked for it for no later request. */
export const CACHED = { revalidated: "no-cache", unkept: "private, no-store" } as const;

/** Returns the response of `asset`, as `cached` lets a cache keep it. `varies` names the request headers beside Accept-Encoding that the
 *  response depends on. */
export async function assetResponse(
	c: Context,
	asset: TServedAsset,
	contentType: string,
	{ cached = CACHED.revalidated, varies = [] }: { cached?: (typeof CACHED)[keyof typeof CACHED]; varies?: readonly string[] } = {},
): Promise<Response> {
	c.header("ETag", asset.etag);
	c.header("Cache-Control", cached);
	c.header("Vary", [...varies, "Accept-Encoding"].join(", "));
	if (c.req.header("if-none-match") === asset.etag) return c.body(null, 304);
	c.header("Content-Type", contentType);
	const accepted = c.req.header("accept-encoding");
	if (accepted === undefined || !GZIP.test(accepted)) return c.body(asset.content);
	c.header("Content-Encoding", "gzip");
	return c.body(await asset.gzipped());
}
