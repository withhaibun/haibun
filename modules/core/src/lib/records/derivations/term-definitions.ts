/**
 * A field's processed term definition, as the served JSON-LD context states it once a JSON-LD processor has applied it: the field's
 * IRI, the kind of RDF term its value is, and the IRI a string value names. `resolveTermDefinitions` reads the definitions from the
 * processed context, and a projection of records to RDF reads them, so its terms are those the records' JSON-LD states.
 */

/** The kinds of RDF term a field's value is: an IRI, an IRI of a vocabulary's term, a JSON literal, or a literal. The first three are
 *  the JSON-LD keywords a term definition states as its `@type`. */
export const TERM_KIND = { iri: "@id", vocabulary: "@vocab", json: "@json", literal: "literal" } as const;
export type TTermKind = (typeof TERM_KIND)[keyof typeof TERM_KIND];

/** What a string value of a field expands through: each term's IRI, each prefix's namespace, and the vocabulary of a bare name. */
export type TValueScope = { readonly terms: ReadonlyMap<string, string>; readonly prefixes: ReadonlyMap<string, string>; readonly vocab?: string };
/** A field's processed definition: its IRI, the kind of term its value is, the datatype the context coerces a literal of the
 *  field to, and the scope a string value that names an IRI expands through. */
export type TTermDefinition = { readonly iri: string; readonly kind: TTermKind; readonly datatype?: string; readonly scope: TValueScope };
/** Each persisted type's processed definitions, by its label and the field's name. */
export type TTermDefinitions = ReadonlyMap<string, ReadonlyMap<string, TTermDefinition>>;

/** An absolute IRI, without the characters an IRI reference in N3 doesn't hold. */
export const ABSOLUTE_IRI = /^[a-z][a-z\d+.-]*:[^\s<>"{}|\\^`]+$/i;
/** The separator of a compact IRI's prefix, and what follows it in an IRI with an authority, which a prefix doesn't expand. */
const [PREFIX_END, AUTHORITY_START] = [":", "//"];

/** Returns the IRI a string value of a field names, as JSON-LD's IRI expansion returns it: a term of the field's vocabulary by
 *  its IRI, a compact IRI through its prefix, an absolute IRI as itself, and a bare name under the field's vocabulary. Returns
 *  undefined where the value doesn't expand to an absolute IRI, for which a record's JSON-LD doesn't state a triple. */
export function valueIri({ kind, scope }: TTermDefinition, value: string): string | undefined {
	const term = kind === TERM_KIND.vocabulary ? scope.terms.get(value) : undefined;
	const colon = value.indexOf(PREFIX_END);
	const namespace = colon > 0 && !value.startsWith(AUTHORITY_START, colon + 1) ? scope.prefixes.get(value.slice(0, colon)) : undefined;
	const compact = namespace === undefined ? undefined : `${namespace}${value.slice(colon + 1)}`;
	const bare = kind === TERM_KIND.vocabulary && scope.vocab !== undefined && !ABSOLUTE_IRI.test(value) ? `${scope.vocab}${value}` : value;
	const expanded = term ?? compact ?? bare;
	return ABSOLUTE_IRI.test(expanded) ? expanded : undefined;
}
