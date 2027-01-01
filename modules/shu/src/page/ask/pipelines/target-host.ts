/**
 * The host a question to a target is sent to, and the records that host is sent, which the page states beside the control that sends the question and
 * reads as it signs what the question's turn may do. The provider that groups the target's type states both.
 */
import * as z from "zod";
import { Access, AccessQuery } from "@haibun/core/lib/domains/access-levels.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { ConversationProviderSchema } from "@haibun/core/lib/conversation/domains/conversation.js";
import { pageBound, QuadEdgeSchema } from "@haibun/core/lib/quad-types.js";
import { EDGES_FIELD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { heldIdOf } from "@haibun/core/lib/records/derivations/record-iri.js";
import type { ConcernCatalogModel } from "@haibun/core/lib/records/derivations/concern-type.js";
import type { rowsOnSite } from "../../controllers/read-controller.js";
import { providerOf, type TTargetHost } from "../derivations/target-provider.js";

const WithEdgesSchema = z.looseObject({ [EDGES_FIELD]: z.array(QuadEdgeSchema) });

// X-DECISION: a target whose provider the page can't read, or that states no host, is sent unrestricted records and the conversation alone, and is named by its own record.
/** Returns the host of `target`, from the record of its provider. */
export async function targetHost(catalog: ConcernCatalogModel, rows: typeof rowsOnSite, target: TIndividualAddress): Promise<TTargetHost> {
	const unread: TTargetHost = { record: target, said: target.id, receives: Access.unrestricted };
	const provider = providerOf(catalog, target.persistedAs);
	if (provider === undefined) return unread;
	const named = { accessLevel: AccessQuery.all, bound: pageBound(1) };
	const [model] = await rows({ ...named, label: target.persistedAs, named: [target.id], withEdges: 1 }, WithEdgesSchema);
	const reached = model?.[EDGES_FIELD].find(({ type }) => type === provider.edge)?.target;
	if (reached === undefined) return unread;
	const id = heldIdOf(reached);
	const [stated] = await rows({ ...named, label: provider.type, named: [id] }, ConversationProviderSchema);
	return stated === undefined ? unread : { record: { persistedAs: provider.type, id }, said: stated.host ?? id, receives: stated.receives ?? Access.unrestricted };
}
