/** The route that serves the guide, beside every page and to every reader, since a person who has no access yet needs it first. It reads no record. */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { POLICY_HEADER } from "@haibun/core/lib/domains/page-reach.js";
import { GUIDE_POLICY, guideHtml } from "../derivations/guide-html.js";
import { GUIDE_ROUTE } from "../domains/guide.js";
import { SHU_TAG } from "../domains/elements.js";
import { hashWithColumns } from "../page/derivations/address.js";
import type { TAddressRoutes } from "./address-reads.js";
import { assetResponse } from "./served-asset.js";

/** Mounts the route of the guide on the instance's server, whose deeds are done at its sign-in page, where it has one, and in the access panel of the app at `app`. */
export function serveGuideRoute({ webserver, bundles, pairingPage }: Pick<TAddressRoutes, "webserver" | "bundles" | "pairingPage">, app: string): void {
	// The guide is one segment below the prefix that serves the site, so an address relative to it carries the prefix.
	const beside = { ...(pairingPage === undefined ? {} : { signIn: `.${pairingPage}` }), askForAccess: `.${app}${hashWithColumns([SHU_TAG.PERMISSIONS])}` };
	webserver.addRouteIfAbsent("get", GUIDE_ROUTE, { description: "The guide that explains the phrases of the page" }, (c) => {
		c.header(POLICY_HEADER, GUIDE_POLICY);
		return assetResponse(c, bundles.derived(guideHtml(beside)), `${MEDIA_TYPE.html}; charset=utf-8`);
	});
}
