/**
 * The equivalence of a record's N3 quads and the quads of its JSON-LD, over every field and edge of every persisted type a set of
 * domains declares. A record's JSON-LD is the record a read returns under the served context, with its type's label as its
 * `@type` and each record it references named by its record IRI. For each field the comparison states one record for each form a
 * value has: text, an absolute IRI, a compact IRI of a bound prefix, a bare name, an integer and a boolean, and for a structured field
 * an object and a list. The quads `recordTerms` states for the record equal the quads the jsonld processor's toRDF states for its JSON-LD, apart from one case: the JSON-LD doesn't
 * state a triple for a string of an IRI field that doesn't expand to an absolute IRI, and the N3 states it as a literal. A module's
 * test passes its own domains. The field that states a record's classes holds text, and each form of it states a class.
 */
import { buildConcernCatalog, getJsonLdContext } from "@haibun/core/lib/domains/hypermedia.js";
import { documentLoader, jsonld, type TProcessedQuad, type TProcessedTerm } from "@haibun/core/lib/jsonld-loader.js";
import { HAIBUN_NS, type TRecordNamespace, type TRegisteredDomain } from "@haibun/core/lib/domains/resources.js";
import { XSD } from "@haibun/core/lib/domains/vocabularies.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { NODE_KEY, referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { TERM_KIND, valueIri, type TTermDefinition, type TTermDefinitions } from "@haibun/core/lib/records/derivations/term-definitions.js";
import { resolveTermDefinitions } from "@haibun/core/lib/records/pipelines/term-definitions.js";
import { documentNode, partsOfDomains, type TPartOf } from "@haibun/core/lib/records/derivations/record-document.js";
import { recordTerms, type TRecordTerms } from "../derivations/n3.js";
import { factsOfRecord } from "../pipelines/reads.js";

/** The id of the record each comparison states, and of the record a reference names. */
const [SUBJECT_ID, REFERENCED_ID] = ["equivalence/subject 1", "equivalence/referenced 1"];
/** Text of each form a field holds, by the form's name. */
const TEXT_FORMS = { text: "a plain value", iri: "urn:example:value", compact: "prov:value", name: "value" } as const;
/** A value of each form a field holds, by the form's name. */
export const VALUE_FORMS = { ...TEXT_FORMS, integer: 7, boolean: true } as const;
/** A value of each form a structured field holds, by the form's name: an object whose keys aren't in canonical order, and a list. */
export const STRUCTURED_FORMS = { object: { second: [2, null], first: "a plain value" }, list: [{ second: 2, first: { name: "value" } }, { first: 1.5 }] } as const;
/** The form of an edge's value: a reference to a record. */
export const REFERENCE_FORM = "reference";

/** A term as a comparison reads it: its kind, its value, and a literal's datatype and language. */
const termKey = (term: TProcessedTerm): string =>
	term.termType === "Literal" ? `"${term.value}"^^<${term.datatype?.value}>${term.language ? `@${term.language}` : ""}` : `<${term.value}>`;
/** The end of the key of a quad whose object is a string literal. */
const STRING_LITERAL_END = `"^^<${XSD.string}>`;
const quadKeys = (quads: readonly TProcessedQuad[]): string[] =>
	quads.map(({ subject, predicate, object }) => `${termKey(subject)} ${termKey(predicate)} ${termKey(object)}`).sort();

/** A comparison of one value of one field: the quads each form of the record states, and whether the value is a string of an IRI
 *  field that doesn't expand to an absolute IRI. */
export type TFieldComparison = { label: string; field: string; form: string; value: unknown; n3: string[]; jsonLd: string[]; unexpanded: boolean };

/** What a comparison reads by: the records' terms, the served context they were made of, its processed definitions, and the records' namespace. */
type TComparing = { terms: TRecordTerms; context: Record<string, unknown>; definitions: TTermDefinitions; records: TRecordNamespace; partOf: TPartOf };

/** Whether a value is a string of an IRI field that a JSON-LD processor doesn't expand to an absolute IRI. */
const isUnexpanded = (definition: TTermDefinition | undefined, value: unknown): boolean =>
	definition !== undefined && definition.kind !== TERM_KIND.literal && typeof value === "string" && valueIri(definition, value) === undefined;

/** Returns the comparison of the record of `label` that states `value` in `field`. */
async function compared(
	{ terms, context, definitions, records, partOf }: TComparing,
	label: string,
	field: string,
	form: string,
	value: unknown,
	isClass = false,
): Promise<TFieldComparison> {
	const document = { "@context": context, ...documentNode(partOf)({ [NODE_KEY.id]: recordIri(label, SUBJECT_ID), [NODE_KEY.type]: label, [field]: value }) };
	const n3 = quadKeys(terms.statements(label, factsOfRecord(label, { [NODE_KEY.id]: recordIri(label, SUBJECT_ID), [field]: value })));
	return {
		label,
		field,
		form,
		value,
		n3,
		jsonLd: quadKeys(await jsonld.toRDF(document, { documentLoader })),
		unexpanded: !isClass && isUnexpanded(definitions.get(label)?.get(field), value),
	};
}

/** Returns the comparison of each form of value of each field, and of a reference through each edge, of each persisted type of `domains`. */
export async function fieldComparisons(domains: Record<string, TRegisteredDomain>, records: TRecordNamespace): Promise<TFieldComparison[]> {
	const catalog = buildConcernCatalog(domains, []);
	const context = getJsonLdContext(domains, HAIBUN_NS, records)["@context"];
	const definitions = await resolveTermDefinitions(context, Object.keys(catalog.persisted));
	const comparing = { terms: recordTerms(catalog, context, records, definitions), context, definitions, records, partOf: partsOfDomains(domains) };
	return Promise.all(
		Object.values(catalog.persisted).flatMap(({ label, properties, edges, classes }) => [
			...Object.keys(properties).flatMap((field) => {
				const isClass = classes?.field === field;
				const valueForms = definitions.get(label)?.get(field)?.kind === TERM_KIND.json ? STRUCTURED_FORMS : VALUE_FORMS;
				return Object.entries(isClass ? TEXT_FORMS : valueForms).map(([form, value]) => compared(comparing, label, field, form, value, isClass));
			}),
			...Object.entries(edges).map(([edge, { targets }]) => compared(comparing, label, edge, REFERENCE_FORM, referenceTo(targets[0] ?? label, REFERENCED_ID))),
		]),
	);
}

/** Whether a comparison's two forms state the same quads. For a string of an IRI field that doesn't expand to an absolute IRI, the
 *  JSON-LD states the record's type alone, and the N3 states the value as a string literal beside it. */
const agrees = ({ n3, jsonLd, unexpanded }: TFieldComparison): boolean =>
	unexpanded
		? jsonLd.length === 1 && n3.length === 2 && n3.includes(itemAt(jsonLd, 0)) && n3.some((quad) => quad.endsWith(STRING_LITERAL_END))
		: JSON.stringify(n3) === JSON.stringify(jsonLd);

/** Returns each difference between a record's N3 quads and the quads of its JSON-LD, naming the type, the field and the value. */
export const equivalenceDifferences = (comparisons: readonly TFieldComparison[]): string[] =>
	comparisons.flatMap((comparison) =>
		agrees(comparison)
			? []
			: [
					`${comparison.label}.${comparison.field} with ${JSON.stringify(comparison.value)}: N3 states ${comparison.n3.join(" . ")}, and JSON-LD states ${comparison.jsonLd.join(" . ")}`,
				],
	);
