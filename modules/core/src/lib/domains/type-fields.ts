/**
 * The fields of a persisted type by the rels its topology maps them to: the rel of a property, the field that states a record's end,
 * the fields a store indexes and digests, the facets, and the order of a read.
 */
import { isSubPropertyOf, LinkRelations, type TPropertyDef, type TRel, type THypermediaTopology } from "./resources.js";
import type { TSearchCondition } from "../steps/domains/quad-types.js";
import { textDigestOf } from "./body-digest.js";

/** Resolve a property def to its rel, regardless of plain-string or object (content / term) form. */
export function relOf(def: TPropertyDef): TRel {
	return typeof def === "string" ? def : (def.rel as TRel);
}

/** Returns the media type a property def declares for its values. */
export const mediaTypeOfDef = (def: string | { mediaType?: string } | object | undefined): string | undefined =>
	typeof def === "object" && "mediaType" in def && typeof def.mediaType === "string" ? def.mediaType : undefined;

/** Returns the field that states when each record of a type ended: the property its topology maps beneath `endTime`, else
 *  the time each record was generated. A type that doesn't declare an end holds entities, and an entity ends at its generation. */
export function endFieldOf(topology: THypermediaTopology): string {
	const ended = Object.entries(topology.properties).find(([, def]) => isSubPropertyOf(relOf(def), LinkRelations.END_TIME.rel));
	return ended === undefined ? LinkRelations.GENERATED_AT_TIME.rel : ended[0];
}

/** The directions in which a read orders its records. */
export const SORT_ORDER = { asc: "asc", desc: "desc" } as const;
/** The direction a read of one type orders its records in where the read doesn't state one: descending, the latest first. */
export const DEFAULT_SORT_ORDER = SORT_ORDER.desc;

/** The fields a store indexes for a persisted type: the id that names a record and its sort columns. A read that filters or orders
 *  by another field reads every record of the type. */
export const indexedFields = (topology: THypermediaTopology): string[] => [
	topology.id,
	...Object.keys(topology.sortColumns === undefined ? {} : topology.sortColumns),
	...Object.keys(topology.digests === undefined ? {} : topology.digests),
];

/** The refusal of a comparison of a digested text other than equality, which names the type, the text and the comparison. */
export const digestedFilterRefusal = (persistedAs: string, predicate: string, operator: string): string =>
	`${persistedAs} indexes ${predicate} by its digest, so a filter on it can use only "is", not ${operator}`;

/** Returns filters with each filter of a digested text replaced by the filter of its digest. Throws for a comparison of a digested
 *  text other than equality, since its digest doesn't order the text. */
export function digestedFilters(topology: THypermediaTopology, filters: readonly TSearchCondition[]): TSearchCondition[] {
	return filters.map((filter) => {
		const digest = topology.digests?.[filter.predicate];
		if (digest === undefined) return filter;
		if (filter.operator !== "eq") throw new Error(digestedFilterRefusal(topology.persistedAs, filter.predicate, filter.operator));
		return { predicate: digest, operator: "eq", value: textDigestOf(String(filter.value)) };
	});
}

/**
 * The properties a type declares as facets: values that categorise a record, such as a folder, an account or a status.
 *
 * A facet is declared once, as a `context` rel, and is queryable by that declaration. A string is otherwise not
 * compared by a filter, since a string holds a body as readily as a word and a store indexes what it can compare. A
 * consumer maps these to whatever a comparison takes, and the declaration states what a facet is.
 */
export function facetFields(topology: THypermediaTopology): string[] {
	return Object.entries(topology.properties)
		.filter(([, def]) => relOf(def) === LinkRelations.CONTEXT.rel)
		.map(([field]) => field)
		.sort();
}

/** Returns the fields a type offers as sub-searches: its facets, and each field its schema states as an enum, whose values are the enum's. */
export const selectFieldsOf = (topology: THypermediaTopology, enums: Readonly<Record<string, readonly string[]>>): string[] =>
	[...new Set([...facetFields(topology), ...Object.keys(enums)])].sort();
