/**
 * Expands a `falls under` comparison to the concepts that fall under its concept, from the concepts a store holds, so a store's read
 * compares a field with each of them (`conceptsUnder`).
 */
import { CONCEPT_LABEL } from "../domains/record-labels.js";
import { AccessQuery } from "../domains/resources.js";
import { statedTotal } from "../domains/counted-pages.js";
import type { TFieldComparison } from "../domains/lists.js";
import { GraphQuerySchema, pageBound } from "../steps/domains/quad-types.js";
import type { IQuadStore } from "../steps/ports.js";
import { conceptLinksOf, conceptsUnder } from "../records/derivations/concepts.js";

/** The most concepts a `falls under` comparison reads to expand its concept. A store that holds more refuses the comparison. */
export const MAX_EXPANDED_CONCEPTS = 500;

/** The refusal of a `falls under` comparison over a store that holds `total` concepts, more than `MAX_EXPANDED_CONCEPTS` reads. */
export const expansionLimitRefusal = (total: string): string =>
	`a "falls under" comparison reads at most ${MAX_EXPANDED_CONCEPTS} concepts (MAX_EXPANDED_CONCEPTS), and the store has ${total}. Compare the field with "is" or "is one of" instead.`;

/** Returns `comparison` with the concept it names expanded to each concept that falls under it, as one of the values a field equals, at
 *  every level the reader holds. A comparison that doesn't name a concept is returned as written. Throws where the store holds more than
 *  `MAX_EXPANDED_CONCEPTS` concepts the reader reads. */
export async function conceptComparison(store: Pick<IQuadStore, "readRecords">, comparison: TFieldComparison): Promise<TFieldComparison> {
	if (comparison.concept !== true) return comparison;
	// U-DECISION (reactions-and-tags step 6): the step reads every held concept, up to its bound, and computes the expansion from them.
	const read = await store.readRecords(GraphQuerySchema.parse({ label: CONCEPT_LABEL, accessLevel: AccessQuery.all, bound: pageBound(MAX_EXPANDED_CONCEPTS) }));
	if (read.total > read.vertices.length) throw new Error(expansionLimitRefusal(statedTotal(read)));
	return { operator: comparison.operator, value: comparison.value, values: conceptsUnder(read.vertices.map(conceptLinksOf), comparison.value) };
}
