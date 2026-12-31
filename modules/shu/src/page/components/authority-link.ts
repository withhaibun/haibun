/** The one link from a place that uses a permission to the graph of permissions about it: about a key, a delegation, or who may read a record. The graph reads each delegation it states
 *  under the page's own key, so the link names none that the page may not read. */
import type { TemplateResult } from "lit";
import type { AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { CAPABILITY_LABEL, mayReadAt } from "@haibun/core/lib/domains/actions.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { pageConcern, type TPageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { AUTHORITY_SAID, PHRASE, type TAuthorityPlace } from "../../domains/guide.js";
import { pageReadsEvery } from "../controllers/authority-controller.js";
import { catalog, hasCatalog } from "../controllers/catalog-controller.js";
import { deploymentAllowedWithoutDelegation, deploymentVerifiesDelegations, isOffline } from "../controllers/hydration-controller.js";
import { hashWithColumns } from "../derivations/address.js";
import { graphRoute } from "../derivations/graph-shown.js";
import { GRAPH_ABOUT } from "../domains/route.js";
import { offersScene } from "../graph/controllers/scenes-controller.js";
import { linkTpl } from "./ref-navigation.js";

// X-DECISION: the link is offered to a page that may read a delegation at each level the type is recorded at. A page that may not would open a graph without the delegation the link is
// about, which reads as a permission that nobody gave.
/** Whether this site has the graph of permissions and the page may read what it draws. */
function offersAuthority(): boolean {
	const type = hasCatalog() && offersScene(BUILT_IN_SCENE.authority) ? catalog().type(CAPABILITY_LABEL) : undefined;
	return type !== undefined && pageReadsEvery(type);
}

/** Returns the link that opens the graph of permissions about `record`, in the words of the place that shows it, or `said` where the place's own text is the link. Undefined where the
 *  site doesn't have the graph, or the page may not read delegations. */
export function authorityLinkTpl(
	place: TAuthorityPlace,
	{ persistedAs, id }: TIndividualAddress,
	{ said = AUTHORITY_SAID[place], concern = pageConcern("authority-link", place) }: { said?: string; concern?: TPageConcern } = {},
): TemplateResult | undefined {
	if (!offersAuthority()) return undefined;
	const shown = { scene: BUILT_IN_SCENE.authority, focus: { label: persistedAs, id }, ...(place === "record" ? { about: GRAPH_ABOUT.readers } : {}) };
	return linkTpl(hashWithColumns([SHU_TAG.POLYMORPHIC_GRAPH_VIEW], graphRoute(shown)), said, { concern, title: `${AUTHORITY_SAID[place]}. ${PHRASE.permissionGraph.means}` });
}

/** Returns the link to who may read `record`, recorded at `level`. Undefined where the instance allows that read without a delegation, and on a page that carries its
 *  records, which no instance serves, since no delegation then decides it. */
export const readersLinkTpl = (record: TIndividualAddress, level: AccessLevel): TemplateResult | undefined =>
	!isOffline() && deploymentVerifiesDelegations() && !mayReadAt(deploymentAllowedWithoutDelegation(), level, undefined, () => false)
		? authorityLinkTpl("record", record)
		: undefined;
