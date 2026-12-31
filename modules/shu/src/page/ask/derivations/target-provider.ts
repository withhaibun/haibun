/** The provider that serves the target of a question, as the target's type declares it, and what the page states of its host. */
import type { Visibility } from "@haibun/core/lib/domains/access-levels.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { ConcernCatalogModel } from "@haibun/core/lib/records/derivations/concern-type.js";

/** Who is sent a question: the record that states it, the name of the host, and the records it is sent. */
export type TTargetHost = { readonly record: TIndividualAddress; readonly said: string; readonly receives: Visibility };

/** The type under which the records of the target type `targets` are grouped, as that type declares it: the provider that serves each model, by the edge that states it. */
export function providerOf(catalog: ConcernCatalogModel, targets: string): { edge: string; type: string } | undefined {
	const declared = catalog.type(targets);
	const edge = declared?.edgeOf(LinkRelations.CONTEXT.rel);
	const type = edge === undefined ? undefined : declared?.reachedBy(edge);
	return edge === undefined || type === undefined ? undefined : { edge, type };
}
