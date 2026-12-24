/** What a snapshot takes of the quads the page merges, and whether they leave it behind the store until its next read. */
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { subjectKey } from "../../client-cache/derivations/quads.js";
import type { TMergeRule } from "../domains/snapshot.js";

// U-DECISION: the page doesn't evaluate a type's query on what the stream announces, since the query can name records the page doesn't hold. A
// written record of a narrowed type is drawn once the store has selected it, which takes a read among the page's live reads.
/** Returns the rule of a page whose reads return the records `selects` selects. A snapshot takes the quads of those records, except of a type its read
 *  narrowed, unless a reader revealed the record. It is behind the store, so its scope reads again, where a record of a narrowed type was written, or
 *  a record it holds moved to a level its read doesn't return. */
export const mergeSelecting =
	(selects: (quad: TQuad) => boolean): TMergeRule =>
	(held, quads, { queries, pinned }) => {
		const narrowed = new Set(Object.keys(queries));
		const [selected, others] = [quads.filter(selects), quads.filter((quad) => !selects(quad))];
		const taken = selected.filter(({ namedGraph, subject }) => !narrowed.has(namedGraph) || pinned.has(subject));
		const moved = new Set(others.filter(({ objectType }) => objectType === undefined).map(subjectKey));
		return { taken, behind: taken.length < selected.length || (moved.size > 0 && held.some((quad) => moved.has(subjectKey(quad)))) };
	};
