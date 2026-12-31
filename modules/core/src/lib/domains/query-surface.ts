/**
 * What a persisted type offers a reader: the primitive that reaches each property, and the type each of its relations reaches. A
 * write holds a record to the edges its type or the shared vocabulary declares.
 */
import * as z from "zod";
import { getRelRange, LinkRelations, placesInCollection, REL_RANGE } from "./resources.js";
import { DOMAIN_UNION } from "./domains.js";

/** Name of the derived index key grouping records by WGS84 geographic cell. No record stores it directly. */
export const SPATIAL_CELL_FIELD = "spatialCell";

/** Refusal message for a persisted type declaring only one of `schema:latitude` or `schema:longitude`. */
export const partialCoordinatesRefusal = (persistedAs: string, declared: string): string =>
	`${persistedAs} declares ${declared} without its paired WGS84 coordinate. Declare both schema:latitude and schema:longitude, or neither`;

/** Returns the field names declared for `schema:latitude` and `schema:longitude`, when a type declares both.
 *  When `label` is passed and only one coordinate relation is declared, throws `partialCoordinatesRefusal`. */
export function coordinateFieldsOf(rels: Readonly<Record<string, string>> | undefined, label?: string): { readonly latField: string; readonly lonField: string } | undefined {
	if (rels === undefined) return undefined;
	const entries = Object.entries(rels);
	const latField = entries.find(([, rel]) => rel === LinkRelations.LATITUDE.rel)?.[0];
	const lonField = entries.find(([, rel]) => rel === LinkRelations.LONGITUDE.rel)?.[0];
	if (latField !== undefined && lonField !== undefined) return { latField, lonField };
	if (label !== undefined && (latField !== undefined || lonField !== undefined)) {
		throw new Error(partialCoordinatesRefusal(label, latField ?? lonField ?? ""));
	}
	return undefined;
}

/** How a reader reaches a property: a filter compares it, or a search reads its text. A property that isn't reached either way is
 *  held and shown, and a reader can't query it. */
export const REACHED_BY = { filter: "filter", search: "search" } as const;
export type TReachedBy = (typeof REACHED_BY)[keyof typeof REACHED_BY];

/**
 * What a type offers a reader: per property, the primitive that reaches it, and per relation its records point through,
 * the type at the other end.
 *
 * A reference read names a record and returns the records pointing at it, so a reader finding the messages a party sent
 * names the party and the relation a message points through, with the message type as the label. The relations and
 * their types are what that read takes. `rels` states the shared vocabulary's relation that classifies each, so an expression
 * over a relation also reads the relations beneath it.
 */
export const QuerySurfaceSchema = z.object({
	label: z.string(),
	properties: z.record(z.string(), z.array(z.enum([REACHED_BY.filter, REACHED_BY.search]))),
	references: z.record(z.string(), z.array(z.string()).min(1)),
	rels: z.record(z.string(), z.string()),
});
export type TQuerySurface = z.infer<typeof QuerySurfaceSchema>;

/** The properties one primitive reaches, from a type's surface. A refusal and an offer name the same fields, so the
 *  reader corrected by one is corrected against the list the other gave them. */
export function reachedBy(surface: TQuerySurface, by: TReachedBy): string[] {
	return Object.entries(surface.properties)
		.filter(([, kinds]) => kinds.includes(by))
		.map(([field]) => field)
		.sort();
}

/** The relations a type's records point through, each with the type at the other end, as `relation (Type)`. */
export function pointsThrough(surface: TQuerySurface): string[] {
	return Object.entries(surface.references)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([relation, ranges]) => `${relation} (${ranges.join(DOMAIN_UNION)})`);
}

/** Whether an edge is a relation of the shared vocabulary that a record of any type may state: one that reaches an IRI, as a typed link in a
 *  text states it, or one that places the record in a collection. */
export const isVocabularyEdge = (edge: string): boolean => getRelRange(edge) === REL_RANGE.iri || placesInCollection(edge);

/** Returns whether a record of the type `surface` describes can hold the edge: its type declares the edge, or the shared vocabulary
 *  holds it. A read of a record's edges reads only these relations. */
export const holdsEdge = ({ references }: TQuerySurface, edge: string): boolean => edge in references || isVocabularyEdge(edge);

/** The refusal of an edge that a type's topology doesn't declare and the vocabulary doesn't hold, which names the edges it declares. */
export const undeclaredEdgeRefusal = (label: string, edge: string, declared: readonly string[]): string =>
	`${label} doesn't declare the edge ${edge}, so a ${label} record can't have it. Declare the edge in the type's topology, or use an edge it declares (${declared.length === 0 ? "it declares none" : declared.join(", ")}).`;

/** Throws where a type's surface doesn't declare the edge a write states and the shared vocabulary doesn't hold it, so a record
 *  holds only the edges its type or the vocabulary declares. */
export function assertDeclaredEdge(surface: TQuerySurface, edge: string): void {
	if (holdsEdge(surface, edge)) return;
	const declared = Object.keys(surface.references);
	throw new Error(undeclaredEdgeRefusal(surface.label, edge, declared));
}
