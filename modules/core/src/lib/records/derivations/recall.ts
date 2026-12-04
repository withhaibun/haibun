/**
 * Who may remove a record its type attributes through an edge declared `recallBy` (reactions-and-tags.md, security 3): the principal
 * the edge reaches, as a tagger recalls their own tag, or the instance acting as itself. Another caller recalls the record by stating
 * when it stopped holding, `invalidatedAtTime`, which keeps it, so an agent doesn't propose it again.
 */
import type { TActingFor } from "../../domains/authority-types.js";
import type { TRecordName } from "../domains/unit.js";

/** States why `acting` may not remove `name`, which `attributed` made; undefined where it may. A record without an attribution is
 *  removed as any record is. */
export function recallRefusal(name: TRecordName, attributed: readonly string[], acting: TActingFor | undefined): string | undefined {
	if (attributed.length === 0 || acting?.root === true) return undefined;
	if (acting !== undefined && attributed.includes(acting.controller)) return undefined;
	const caller = acting === undefined ? "a caller that didn't prove a key" : acting.controller;
	return `${name.label} "${name.id}" is attributed to ${attributed.join(", ")}, so ${caller} doesn't remove it: only whoever made it does. Recall it by stating its invalidatedAtTime`;
}
