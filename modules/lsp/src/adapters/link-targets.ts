/** The store of a running instance as a typed link's completion reads it: a search over RPC, each call proved as `npm run rpc` proves its calls. */
import type { TRequestSigner } from "@haibun/core/lib/domains/authority-types.js";
import { searchedLinkTargets, type TSearchLinkTargets } from "@haibun/core/lib/domains/link-completion.js";
import type { TLinkVocabulary } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { GraphQueryResultSchema } from "@haibun/core/lib/steps/domains/quad-types.js";
import { callShownStep } from "@haibun/core/lib/transport/adapters/rpc-call.js";

/** The step the search calls, by its name, which every store's stepper that reads a graph query declares. */
const GRAPH_QUERY_STEP = "graphQuery";

/** Searches the store of the instance at `base` for a draft's targets, each call proved by the signer `signer` returns where this process
 *  holds one. Where no instance is named, none responds, or no signer is held, the search reads nothing and states why, with `remedy`. */
export function instanceLinkTargets(base: string | undefined, remedy: string, signer: () => TRequestSigner | undefined, vocab: () => TLinkVocabulary): TSearchLinkTargets {
	return async (draft) => {
		if (base === undefined) return { unread: `link completion reads no store, since no running instance is named: ${remedy}` };
		const sign = signer();
		if (sign === undefined)
			return { unread: `link completion reads no store at ${base}, since this process holds no authority that signs a call: load a stepper that registers one` };
		const find = <T extends { stepName: string }>(steps: readonly T[]) => steps.find(({ stepName }) => stepName === GRAPH_QUERY_STEP);
		try {
			return await searchedLinkTargets(draft, vocab(), async (query) => {
				const answer = await callShownStep(base, GRAPH_QUERY_STEP, find, { query }, sign);
				return answer.kind === "refused" ? { refused: `${base} refused it: ${answer.error}` } : GraphQueryResultSchema.parse(answer.body);
			});
		} catch (err) {
			return { unread: `link completion reads no store, since the instance at ${base} doesn't respond: ${errorDetail(err)}` };
		}
	};
}
