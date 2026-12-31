/** A site that records delegations: the type of a delegation as the terms of a capability declare it, and what a link to the graph of permissions opens. */
import { CAPABILITY_LABEL } from "@haibun/core/lib/domains/actions.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { LinkRelations, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { SHU_TARGETS } from "../domains/concern-targets.js";
import type { TAuthorityPlace } from "../domains/guide.js";
import { statedBy } from "../page/derivations/address.js";
import { graphShownBy, type TGraphShown } from "../page/derivations/graph-shown.js";
import { INITIAL_ROUTE } from "../page/domains/route.js";
import { catalogOf, declareSpec, type TCatalogSpec } from "./catalog-fixture.js";

const DELEGATIONS: TCatalogSpec = {
	types: [CAPABILITY_LABEL, PRINCIPAL_LABEL],
	rels: {
		[CAPABILITY_LABEL]: { allowedAction: LinkRelations.ALLOWED_ACTION.rel, invocationTarget: LinkRelations.INVOCATION_TARGET.rel, controller: LinkRelations.CONTROLLER.rel },
	},
	edgeRanges: { [CAPABILITY_LABEL]: { controller: [PRINCIPAL_LABEL] } },
};

/** The catalog of a site that records delegations. */
export const delegationsCatalog = () => catalogOf(DELEGATIONS);

/** Declares the types of a site that records delegations. */
export const declareDelegations = (): void => declareSpec(DELEGATIONS);

/** Returns each link to the graph of permissions about `place` that `root` shows: its text, and the graph it opens. */
export const authorityLinks = (root: ParentNode | null, place: TAuthorityPlace): { said: string; shown: TGraphShown }[] =>
	[...(root?.querySelectorAll<HTMLAnchorElement>(targetSelector(SHU_TARGETS["authority-link"](place))) ?? [])].map((link) => ({
		said: link.textContent.trim(),
		shown: graphOpenedBy(link),
	}));

/** Returns the graph the address of `link` states. */
export const graphOpenedBy = (link: HTMLAnchorElement): TGraphShown => graphShownBy({ ...INITIAL_ROUTE, ...statedBy(new URL(link.href, window.location.href).hash).patch });
