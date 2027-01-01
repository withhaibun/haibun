/**
 * The route that serves a source file at the address a source link names, `/source/<package>/<path>`, as text and as a page. It reads the file by
 * the instance's own step, as the reader the request proves, so it serves only the files that step returns: those a loaded declaration
 * names, and the features, modules, documents and rule sets git lists in the checkouts the instance runs from.
 */
import { sourceHtml } from "../derivations/source-html.js";
import { paneHref } from "../page/derivations/pane-kinds.js";
import { ADDRESS_VARIES, callAsReader, inAcceptedFormat, mountAddress, pageResponse, unreachedResponse, type TAddressRoutes, type TServedFormat } from "./address-reads.js";
import { assetResponse } from "./served-asset.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { SOURCES_PATH } from "@haibun/core/lib/domains/served-paths.js";
import { SourceFileSchema, sourceNamed } from "@haibun/core/lib/domains/source-link.js";
import { SHOW_SOURCE_METHOD } from "@haibun/core/lib/steps/domains/step-discovery.js";

/** The route of a source file: every address below the sources, since a package's name and a path have any number of segments. */
export const SOURCE_ROUTE = `${SOURCES_PATH}*`;
/** What a response says of an address that serves its reader no source, whichever the reason. */
export const NO_SOURCE_SAID = "This instance has no source file at this address that this request may read.";

const SOURCE_FORMATS: readonly TServedFormat[] = [{ mediaType: MEDIA_TYPE.plain, as: MEDIA_TYPE.plain }, { mediaType: MEDIA_TYPE.html }];

/** Mounts the route of the instance's sources on its server. */
export const serveSourceRoute = (routes: TAddressRoutes): void =>
	mountAddress(routes, SOURCE_ROUTE, "A source file a declaration links, as text or as a page", (c, baseIri, keeps) => {
		const named = sourceNamed(new URL(c.req.url).pathname.slice(SOURCES_PATH.length));
		const opensAt = named === undefined ? undefined : paneHref({ paneType: "source", ...named });
		return inAcceptedFormat(routes, c, SOURCE_FORMATS, async (format) => {
			const read = named === undefined ? undefined : await callAsReader(routes, SHOW_SOURCE_METHOD, named, "path");
			if (read === undefined) return unreachedResponse(routes, c, { said: NO_SOURCE_SAID, opensAt, baseIri }, format);
			const source = SourceFileSchema.parse(read);
			if (format.mediaType === MEDIA_TYPE.html) return await pageResponse(c, routes, routes.page(c, opensAt, { title: source.path, html: sourceHtml(source) }), keeps(undefined));
			return await assetResponse(c, routes.bundles.derived(source.text), MEDIA_TYPE.plain, { cached: keeps(undefined), varies: ADDRESS_VARIES });
		});
	});
