/** What a snapshot takes of the quads the page merges, and whether they leave it behind the store until its next read. */
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { AccessQueryLevel } from "@haibun/core/lib/domains/access-levels.js";
import { readsNamed, selectsLevel } from "../../derivations/access.js";
import { subjectKey } from "../../client-cache/derivations/quads.js";
import type { TMergeRule } from "../domains/snapshot.js";

// U-DECISION: the page doesn't evaluate a type's query on what the stream announces, since the query can name records the page doesn't hold. A
// written record of a narrowed type is drawn once the store has selected it, which takes a read among the page's live reads.
/** Returns the rule of a page that reads at `level`. A snapshot takes the quads of the records its reads select, except of a type its read narrowed, and
 *  those of a record a reader revealed, which the page read by its name. It is behind the store, so its scope reads again, where a record of a
 *  narrowed type was written, or a record it holds moved to a level its read doesn't return. */
export const mergeAt = (level: AccessQueryLevel): TMergeRule => {
	const [selects, named] = [selectsLevel(level), readsNamed(level)];
	return (held, quads, { queries, pinned }) => {
		const narrowed = new Set(Object.keys(queries));
		const returned = (quad: TQuad): boolean => (pinned.has(quad.subject) ? named(quad) : selects(quad));
		const [read, others] = [quads.filter(returned), quads.filter((quad) => !returned(quad))];
		const taken = read.filter(({ namedGraph, subject }) => !narrowed.has(namedGraph) || pinned.has(subject));
		const moved = new Set(others.filter(({ objectType }) => objectType === undefined).map(subjectKey));
		return { taken, behind: taken.length < read.length || (moved.size > 0 && held.some((quad) => moved.has(subjectKey(quad)))) };
	};
};
