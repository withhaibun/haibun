/** What a batch of the page's events announces of one text's draft: the updates written in it, and whether the text or its drafts changed. */
import { BODY_LABEL, TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { DRAFT_SOURCE } from "@haibun/core/lib/domains/text-draft.js";

/** Returns the ids of the updates of the text of `body` that `quads` announce, and whether they announce a write of that text or of a draft of it. An
 *  announcement holds a long value cut, so the page reads each update it heard of. */
export function heardOf(quads: readonly TQuad[], body: string): { readonly updates: string[]; readonly rewritten: boolean } {
	const ofText = quads.filter(({ predicate, object }) => predicate === DRAFT_SOURCE && object === body);
	return {
		updates: [...new Set(ofText.flatMap(({ namedGraph, subject }) => (namedGraph === TEXT_DRAFT_UPDATE_LABEL ? [subject] : [])))],
		rewritten: ofText.some(({ namedGraph }) => namedGraph === TEXT_DRAFT_LABEL) || quads.some(({ namedGraph, subject }) => namedGraph === BODY_LABEL && subject === body),
	};
}
