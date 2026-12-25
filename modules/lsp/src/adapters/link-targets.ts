/** The store of a running instance as a typed link's completion reads it: a search over RPC, each call proved as `npm run rpc` proves its calls. */
import type { TRequestSigner } from "@haibun/core/lib/domains/authority-types.js";
import { AccessQuery } from "@haibun/core/lib/domains/access-levels.js";
import { searchedLinkTargets, type TSearchLinkTargets } from "@haibun/core/lib/domains/link-completion.js";
import type { TLinkVocabulary } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { GraphQueryResultSchema } from "@haibun/core/lib/steps/domains/quad-types.js";
import { HostCalls } from "@haibun/core/lib/transport/adapters/rpc-call.js";

/** The step the search calls, by its name, which every store's stepper that reads a graph query declares. */
const GRAPH_QUERY_STEP = "graphQuery";

/** The reason a link completion reads nothing where no instance is configured, with the remedy that configures one. */
export const noInstanceRefusal = (remedy: string): string => `link completion can't search for link targets because no running instance is configured. ${remedy}`;

/** The reason a link completion reads nothing of the instance at `base` where this process holds no key to sign its requests with. */
export const unsignedSearchRefusal = (base: string): string =>
	`link completion can't search the instance at ${base} because this process has no key to sign its requests with. Load a stepper that registers a request signer.`;

/** The reason a link completion reads nothing of the instance at `base` that doesn't respond, with the error that says why. */
export const unrespondingInstanceRefusal = (base: string, detail: string): string =>
	`link completion can't search for link targets because the instance at ${base} didn't respond: ${detail}`;

/** Searches the store of the instance at `base` for a draft's targets, each call proved by the signer `signer` returns where this process
 *  holds one. Where no instance is named, none responds, or no signer is held, the search reads nothing and states why, with `remedy`. */
export function instanceLinkTargets(base: string | undefined, remedy: string, signer: () => TRequestSigner | undefined, vocab: () => TLinkVocabulary): TSearchLinkTargets {
	return async (draft) => {
		if (base === undefined) return { unread: noInstanceRefusal(remedy) };
		const sign = signer();
		if (sign === undefined) return { unread: unsignedSearchRefusal(base) };
		const find = <T extends { stepName: string }>(steps: readonly T[]) => steps.find(({ stepName }) => stepName === GRAPH_QUERY_STEP);
		try {
			return await searchedLinkTargets(draft, vocab(), AccessQuery.all, async (query) => {
				const answer = await (await HostCalls.at(base)).shownStep(GRAPH_QUERY_STEP, find, { query }, sign);
				return answer.kind === "refused" ? { refused: `${base} refused it: ${answer.error}` } : GraphQueryResultSchema.parse(answer.body);
			});
		} catch (err) {
			return { unread: unrespondingInstanceRefusal(base, errorDetail(err)) };
		}
	};
}
