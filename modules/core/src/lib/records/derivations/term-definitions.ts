/**
 * A field's processed term definition, as the served JSON-LD context states it once a JSON-LD processor has applied it: the field's
 * IRI, the kind of RDF term its value is, and the IRI a string value names. `resolveTermDefinitions` reads the definitions from the
 * processed context, and a projection of records to RDF reads them, so its terms are those the records' JSON-LD states.
 */
import type { TClassField } from "../../domains/context-terms.js";
import { isAbsoluteIri } from "../../domains/iri.js";
import { JSON_LD_JSON, RDF } from "../../domains/vocabularies.js";

/** The kinds of RDF term a field's value is: an IRI, an IRI of a vocabulary's term, a JSON literal, or a literal. The first three are
 *  the JSON-LD keywords a term definition states as its `@type`. */
export const TERM_KIND = { iri: "@id", vocabulary: "@vocab", json: JSON_LD_JSON, literal: "literal" } as const;
export type TTermKind = (typeof TERM_KIND)[keyof typeof TERM_KIND];

/** What a string value of a field expands through: each term's IRI, each prefix's namespace, and the vocabulary of a bare name. */
export type TValueScope = { readonly terms: ReadonlyMap<string, string>; readonly prefixes: ReadonlyMap<string, string>; readonly vocab?: string };
/** A field's processed definition: its IRI, the kind of term its value is, the datatype the context coerces a literal of the
 *  field to, and the scope a string value that names an IRI expands through. */
export type TTermDefinition = { readonly iri: string; readonly kind: TTermKind; readonly datatype?: string; readonly scope: TValueScope };
/** Each persisted type's processed definitions, by its label and the field's name. */
export type TTermDefinitions = ReadonlyMap<string, ReadonlyMap<string, TTermDefinition>>;

/** The definition of the field that states the classes of a type's records: `rdf:type`, with the vocabulary that names a class (`classIriOf`). */
export type TClassDefinition = { readonly iri: string; readonly classes: TClassField };

/** The refusal of a type's field that the served context leaves without a definition. */
export const undefinedTermRefusal = (label: string, key: string): string =>
	`the served context doesn't define the field ${key} of ${label}, so no term states its value. Declare the field with a term of a vocabulary, or pass the definitions that resolveTermDefinitions returns for the same domains`;

/** Returns the definition of the field or edge `key` of a type. The field that states a record's classes is `rdf:type`, whichever keyword a published context maps
 *  it to. The id field that a published context names the record by has none, since the record's own IRI states it. Throws for another key without one. */
export function statedDefinition(
	{ label, idField, classes }: { readonly label: string; readonly idField: string; readonly classes?: TClassField },
	defined: ReadonlyMap<string, TTermDefinition>,
	key: string,
): TTermDefinition | TClassDefinition | undefined {
	if (classes !== undefined && key === classes.field) return { iri: RDF.type, classes };
	const definition = defined.get(key);
	if (definition === undefined && key !== idField) throw new Error(undefinedTermRefusal(label, key));
	return definition;
}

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
	const bare = kind === TERM_KIND.vocabulary && scope.vocab !== undefined && !isAbsoluteIri(value) ? `${scope.vocab}${value}` : value;
	const expanded = term ?? compact ?? bare;
	return isAbsoluteIri(expanded) ? expanded : undefined;
}
