/** The response of a text a server serves under a tag of its content: a file of the page's build, the JSON-LD context, or a record in one of
 *  its formats. A request that states the present tag gets a 304, and another gets the text, gzipped where the request accepts gzip. */
import type { Context } from "@haibun/web-server-hono/defs.js";
import { CACHED, CACHE_FIELD } from "@haibun/web-server-hono/domains/cache-fields.js";
import type { TServedAsset } from "../ports.js";

/** An Accept-Encoding header that accepts gzip. */
const GZIP = /\bgzip\b/;

/** Returns the response of `asset`, with the fields `cached` that state what a cache keeps of it, which for what isn't a record is to ask again under its tag. `varies` names the request headers beside Accept-Encoding that the
 *  response depends on. */
export async function assetResponse(
	c: Context,
	asset: TServedAsset,
	contentType: string,
	{ cached = { [CACHE_FIELD.control]: CACHED.revalidated }, varies = [] }: { cached?: Readonly<Record<string, string>>; varies?: readonly string[] } = {},
): Promise<Response> {
	c.header("ETag", asset.etag);
	for (const [field, value] of Object.entries(cached)) c.header(field, value);
	c.header("Vary", [...varies, "Accept-Encoding"].join(", "));
	if (c.req.header("if-none-match") === asset.etag) return c.body(null, 304);
	c.header("Content-Type", contentType);
	const accepted = c.req.header("accept-encoding");
	if (accepted === undefined || !GZIP.test(accepted)) return c.body(asset.content);
	c.header("Content-Encoding", "gzip");
	return c.body(await asset.gzipped());
}
