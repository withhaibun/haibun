/**
 * The route that serves a source file at the address a source link names, `/source/<package>/<path>`, as text and as a page. It reads the file by
 * the instance's own step, as the reader the request proves, so it serves only the files that step returns: those a loaded declaration, or
 * a line or a record the instance read, names.
 */
import { sourceHtml } from "../derivations/source-html.js";
import { paneHref } from "../page/derivations/pane-kinds.js";
import { ADDRESS_VARIES, callAsReader, inAcceptedFormat, mountAddress, unreachedResponse, type TAddressRoutes, type TServedFormat } from "./address-reads.js";
import { CACHED, assetResponse } from "./served-asset.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { SOURCES_PATH, SourceFileSchema, SourceNameSchema } from "@haibun/core/lib/domains/source-link.js";
import { SHOW_SOURCE_METHOD } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { routeParameters } from "@haibun/web-server-hono/domains/transport.js";

/** The route of a source file. Its package and its path are each one path segment. */
export const SOURCE_ROUTE = `${SOURCES_PATH}:package/:path`;
/** What a response says of an address that serves its reader no source, whichever the reason. */
export const NO_SOURCE_SAID = "This instance has no source file at this address that this request may read.";

const SOURCE_FORMATS: readonly TServedFormat[] = [{ mediaType: MEDIA_TYPE.plain, as: MEDIA_TYPE.plain }, { mediaType: MEDIA_TYPE.html }];

/** Mounts the route of the instance's sources on its server. */
export const serveSourceRoute = (routes: TAddressRoutes): void =>
	mountAddress(routes, SOURCE_ROUTE, "A source file a declaration links, as text or as a page", (c, baseIri) => {
		const named = SourceNameSchema.safeParse(routeParameters(SOURCE_ROUTE, new URL(c.req.url).pathname));
		const opensAt = named.success ? paneHref({ paneType: "source", ...named.data }) : undefined;
		return inAcceptedFormat(routes, c, SOURCE_FORMATS, async (format) => {
			const read = named.success ? await callAsReader(routes, SHOW_SOURCE_METHOD, named.data, "path") : undefined;
			if (read === undefined) return unreachedResponse(routes, c, { route: SOURCE_ROUTE, said: NO_SOURCE_SAID, opensAt, baseIri }, format);
			const source = SourceFileSchema.parse(read);
			if (format.mediaType === MEDIA_TYPE.html) return c.html(routes.page(c, SOURCE_ROUTE, opensAt, sourceHtml(source)));
			return await assetResponse(c, routes.bundles.derived(source.text), MEDIA_TYPE.plain, { cached: CACHED.unkept, varies: ADDRESS_VARIES });
		});
	});
