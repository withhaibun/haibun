/**
 * The predicates a statement read takes: each relation that a record of any type may state as an edge.
 */
import { isVocabularyEdge } from "../../domains/query-surface.js";
import { LinkRelations } from "../../domains/resources.js";

/** Returns every rel in LinkRelations that a record of any type may state as an edge (`isVocabularyEdge`) and that isn't abstract. A reader picks a predicate from
 *  this list and doesn't guess one. */
export function statementPredicates(): string[] {
	return Object.values(LinkRelations)
		.filter((entry) => isVocabularyEdge(entry.rel) && !(entry as { abstract?: boolean }).abstract)
		.map((entry) => entry.rel);
}
