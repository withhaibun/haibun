/** The route that serves the guide, beside every page and to every reader, since a person who has no access yet needs it first. It reads no record. */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { POLICY_HEADER } from "@haibun/core/lib/domains/page-reach.js";
import { GUIDE_POLICY, guideHtml } from "../derivations/guide-html.js";
import { GUIDE_ROUTE } from "../domains/guide.js";
import type { TAddressRoutes } from "./address-reads.js";
import { assetResponse } from "./served-asset.js";

/** Mounts the route of the guide on the instance's server. */
export function serveGuideRoute({ webserver, bundles }: Pick<TAddressRoutes, "webserver" | "bundles">): void {
	webserver.addRouteIfAbsent("get", GUIDE_ROUTE, { description: "The guide that explains the phrases of the page" }, (c) => {
		c.header(POLICY_HEADER, GUIDE_POLICY);
		return assetResponse(c, bundles.derived(guideHtml()), `${MEDIA_TYPE.html}; charset=utf-8`);
	});
}
