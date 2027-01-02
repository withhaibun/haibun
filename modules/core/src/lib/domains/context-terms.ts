/**
 * The terms of the served JSON-LD context: the context a feature declares a type by, the namespaces a type's terms expand through,
 * the term and the IRI of a type's field, and the checks that hold a type's declaration to the vocabularies it binds.
 */
import * as z from "zod";
import { iriEndOf, isIriText } from "./iri.js";
import { JSON_LD_JSON, NAMESPACE, RDF_TYPE_TERM, XSD_BOOLEAN, XSD_DATE_TIME, XSD_INTEGER } from "./vocabularies.js";
import {
	DeclaredLevelsSchema,
	edgeRelOf,
	fieldIri,
	HAIBUN_NS,
	HAIBUN_PREFIX,
	LinkRelations,
	propertyIriOf,
	propertyVocabOf,
	servedUnder,
	topologyEdges,
	type THypermediaTopology,
	type TPropertyDef,
	type TRecordNamespace,
} from "./resources.js";
import { relOf } from "./type-fields.js";
import { segmentText } from "./web-address.js";

/** The refusal of a type whose fields `fields` have one IRI. */
export const termSharedRefusal = (label: string, domainKey: string, iri: string, fields: readonly string[]): string =>
	`${persistedDomainNamed(label, domainKey)} declares ${fields.map((field) => `"${field}"`).join(" and ")} by one IRI, ${iri}, so a reader of its statements can't tell which field one is of. Leave the IRI to the field that means what its vocabulary states, and declare each other field by its relation alone, which gives it a term of its own beneath the relation's`;

/** Throws where two of the fields and edges of a type have one IRI. A statement in RDF names its field by the IRI alone. */
export function assertTermsDistinct(label: string, domainKey: string, topology: THypermediaTopology): void {
	const fields = new Set([...Object.keys(topology.properties), ...Object.keys(topologyEdges(topology))]);
	for (const [iri, sharing] of Map.groupBy(fields, (field) => declaredFieldIri(topology, field)))
		if (sharing.length > 1) throw new Error(termSharedRefusal(label, domainKey, iri, sharing));
}

/** The character every JSON-LD keyword begins with, such as `@id` and `@type` (JSON-LD 1.1 §1.7). */
export const JSON_LD_KEYWORD = "@";

/** A JSON-LD @context as a feature declares a type by one: each term's IRI, or its IRI with its type and range, the
 *  terms a reader filters by, and the level at which the type's records are stored. */
export const HypermediaContextSchema = z.object({
	"@context": z.record(z.string(), z.union([z.string(), z.object({ "@id": z.string(), "@type": z.string().optional(), range: z.string().optional() })])),
	"@queryable": z.array(z.string()).optional(),
	"@accessLevel": DeclaredLevelsSchema,
	/** The declared types that don't share a record with this one (owl:disjointWith), for a case a standard vocabulary
	 *  doesn't state. */
	"@disjointWith": z.array(z.string().min(1)).optional(),
});
export type THypermediaContext = z.infer<typeof HypermediaContextSchema>;

/** A JSON-LD node object: an optional `@context`, an optional `@id`/`@type`, and any number of term→value entries. THE
 *  one shape every linked-data projection in the system produces: a served vertex, a view's `summarizeForContext`, the
 *  chat pane manifest, the graph export, so they share this contract instead of each being `unknown`. The `@context`
 *  form reuses {@link THypermediaContext}'s, plus the string-URL and array forms a 1.1 processor accepts. */
export type TLinkedData = {
	"@context"?: THypermediaContext["@context"] | string | ReadonlyArray<THypermediaContext["@context"] | string>;
	"@id"?: string;
	"@type"?: string | string[];
	[term: string]: unknown;
};

/** The name of a persisted type in the messages that refuse its declaration: its type label and the domain key that declares it. */
export const persistedDomainNamed = (label: string, domainKey: string): string => `persisted domain "${label}" (${domainKey})`;

/** The refusal of schema fields that the topology doesn't name as a property or an edge. */
export const fieldsUnnamedRefusal = (label: string, domainKey: string, unnamed: string[]): string =>
	`${persistedDomainNamed(label, domainKey)} has schema fields that are missing from its topology: ${unnamed.join(", ")}. Map each field to its relation in topology.properties or topology.edges, or remove it from the schema`;

/** The refusal of a property that maps to `tag` where a relation is named for the property. */
export const tagUnclaimedRefusal = (label: string, domainKey: string, field: string, named: { rel: string; uri: string }): string =>
	`${persistedDomainNamed(label, domainKey)} maps property "${field}" to "${LinkRelations.TAG.rel}", but a relation named "${named.rel}" (${named.uri}) exists for a property of that name. Map "${field}" to "${named.rel}"`;

/** The refusal of a term whose CURIE prefix the type does not bind to a namespace. */
export const prefixUnboundRefusal = (label: string, domainKey: string, where: string, term: string, prefix: string): string =>
	`${persistedDomainNamed(label, domainKey)} ${where} uses "${term}", but the prefix "${prefix}:" has no namespace. Declare it in topology.namespaces so that the served @context can resolve it`;

/** The refusal of a JSON-LD keyword as a term. A keyword is part of a node's syntax, so no vocabulary defines it and no statement has it for its predicate. */
export const keywordTermRefusal = (term: string): string =>
	`"${term}" is a keyword of JSON-LD, which no vocabulary defines, so it can't be the term of a field. Declare a field whose values are classes of the record with the term ${RDF_TYPE_TERM}, and name the record by its type's id field`;

/** The refusal of a field that states the classes of a record and doesn't declare the vocabulary that defines them. */
export const classVocabularyRefusal = (label: string, domainKey: string, field: string): string =>
	`${persistedDomainNamed(label, domainKey)} states the classes of its records by the property "${field}", and doesn't declare the vocabulary that a class's name is a term of. Declare it as the property's \`vocab\``;

/** Throws where a schema field isn't a property or an edge of the topology. The store holds such a field and serves it
 *  without a term. */
export function assertFieldsNamed(label: string, domainKey: string, topology: THypermediaTopology, fields: string[]): void {
	const unnamed = fields.filter((field) => topology.properties[field] === undefined && topology.edges?.[field] === undefined);
	if (unnamed.length > 0) throw new Error(fieldsUnnamedRefusal(label, domainKey, unnamed));
}

/** Each relation by its rel and by the local name of its IRI. A rel takes precedence over another relation's local name. */
const RELATION_BY_NAME: ReadonlyMap<string, { rel: string; uri: string }> = new Map([
	...Object.values(LinkRelations).map((relation) => [relation.uri.slice(relation.uri.indexOf(":") + 1), relation] as const),
	...Object.values(LinkRelations).map((relation) => [relation.rel, relation] as const),
]);

/** Throws where a property maps to `tag` and a relation's rel or IRI local name is the property's name. `tag` states only
 *  that a record carries a value, and the named relation states what the value is. */
export function assertTagUnclaimed(label: string, domainKey: string, topology: THypermediaTopology): void {
	for (const [field, def] of Object.entries(topology.properties)) {
		const named = RELATION_BY_NAME.get(field);
		if (relOf(def) === LinkRelations.TAG.rel && named !== undefined && named.rel !== LinkRelations.TAG.rel) throw new Error(tagUnclaimedRefusal(label, domainKey, field, named));
	}
}

/** The CURIE prefix a term names, or "" for a bare local name or an absolute IRI (these don't bind a vocabulary). */
function curiePrefix(term: string): string {
	if (term.startsWith("http://") || term.startsWith("https://")) return "";
	const colon = term.indexOf(":");
	return colon > 0 ? term.slice(0, colon) : "";
}

/**
 * A type may not claim a term in a vocabulary it has not bound. Every CURIE a topology uses: its class (`type`), the
 * classes it states it is a kind of (`subClassOf`), and the genuine IRIs its properties/edges declare, must resolve
 * through a prefix core binds (STANDARD_NAMESPACES + hbn) or one the type declares itself (`topology.namespaces`).
 *
 * Unbound, the prefix still serves: `getJsonLdContext` emits the term and the reader's JSON-LD doesn't resolve it to an IRI:
 * a claim about a standard that a processor can't follow, and the served context doesn't report it. The rel checks beside this one already
 * hold a type to its own vocabulary; this holds it to the standards it names.
 */
export function assertBoundPrefixes(label: string, domainKey: string, topology: THypermediaTopology): void {
	const bound = new Set([...Object.keys(STANDARD_NAMESPACES), "hbn", ...(topology.namespaces === undefined ? [] : Object.keys(topology.namespaces))]);
	const claims: Array<[string, string]> = [];
	if (topology.type) claims.push(["type", topology.type]);
	if (topology.subClassOf !== undefined) for (const superClass of [topology.subClassOf].flat()) claims.push(["subClassOf", superClass]);
	for (const [field, def] of Object.entries(topology.properties)) {
		const iri = propertyIriOf(def);
		if (iri) claims.push([`property "${field}"`, iri]);
	}
	for (const [edgeField, edgeDef] of topology.edges === undefined ? [] : Object.entries(topology.edges)) {
		if (edgeDef.iri) claims.push([`edge "${edgeField}"`, edgeDef.iri]);
	}
	const classField = Object.keys(topology.properties).find((field) => statesClasses(topology.properties[field]));
	if (classField !== undefined && classFieldOf(topology) === undefined) throw new Error(classVocabularyRefusal(label, domainKey, classField));
	for (const [where, term] of claims) {
		if (term.startsWith(JSON_LD_KEYWORD)) throw new Error(`${persistedDomainNamed(label, domainKey)} ${where}: ${keywordTermRefusal(term)}`);
		const prefix = curiePrefix(term);
		if (prefix && !bound.has(prefix)) throw new Error(prefixUnboundRefusal(label, domainKey, where, term, prefix));
	}
}

/** The vocabularies core itself binds: the standards every domain may name, without declaring them. A consumer's own
 *  prefixes are NOT here: each domain declares those in `topology.namespaces`. ONE source, so what is served and what
 *  `assertBoundPrefixes` accepts cannot drift: a prefix that resolves in the context is exactly one a type may use. */
const SERVED_PREFIXES = [
	"as",
	"foaf",
	"dcterms",
	"dc",
	"time",
	"prov",
	"sec",
	"didv",
	"sosa",
	"schema",
	"oa",
	"skos",
	"cito",
	"earl",
	"ptr",
	"ldp",
	"otel",
	"rdf",
	"rdfs",
	"owl",
	"xsd",
	"geo",
	"geosparql",
] as const;
/** Each prefix's namespace, as the served context binds it. */
const namespacesOf = (prefixes: readonly (keyof typeof NAMESPACE)[]): Record<string, string> => Object.fromEntries(prefixes.map((prefix) => [prefix, NAMESPACE[prefix]]));
// A pure call, so a page that doesn't serve a context leaves the namespaces out of its bundle.
export const STANDARD_NAMESPACES = /* @__PURE__ */ namespacesOf(SERVED_PREFIXES);

/** Returns the term of a type's field or edge, as the served context names it: the standard term the field declares, or the
 *  term `fieldIri` gives it. Throws where the type doesn't declare the field. */
export function fieldTermOf(topology: THypermediaTopology, field: string): string {
	const property = topology.properties[field];
	if (property !== undefined) return fieldIri(topology, field, relOf(property), propertyIriOf(property));
	const edge = topologyEdges(topology)[field];
	if (edge === undefined) throw new Error(`${topology.persistedAs} doesn't declare the field ${field}. Use a field its topology declares.`);
	return fieldIri(topology, field, edgeRelOf(field, edge), edge.iri);
}

/** Returns the namespaces the terms of a type expand through, as the served context binds them: the standards core binds,
 *  haibun's own, and the type's. */
export const namespacesOfType = (topology: Pick<THypermediaTopology, "namespaces">): Record<string, string> => ({
	...STANDARD_NAMESPACES,
	[HAIBUN_PREFIX]: HAIBUN_NS,
	...topology.namespaces,
});

const CURIE = /^([A-Za-z][\w-]*):(?!\/\/)(.+)$/;
const ABSOLUTE_IRI = /^[a-z][a-z\d+.-]*:\/\//i;

/** The refusal of a CURIE whose prefix the served context doesn't bind, which names the prefix and the term. */
export const unboundPrefixRefusal = (prefix: string, term: string): string =>
	`the prefix ${prefix} of ${term} isn't bound in the served @context. Declare it in the type's \`namespaces\`.`;

/** Returns the IRI a term names: an absolute IRI as itself, a CURIE through the context's prefixes, and a bare name in the
 *  haibun namespace. Throws where a CURIE's prefix isn't bound in the context, and for a keyword of JSON-LD. */
export function iriIn(context: Record<string, unknown>, term: string): string {
	if (term.startsWith(JSON_LD_KEYWORD)) throw new Error(keywordTermRefusal(term));
	if (ABSOLUTE_IRI.test(term)) return term;
	const curie = CURIE.exec(term);
	const [prefix, local] = curie === null ? [HAIBUN_PREFIX, term] : [curie[1], curie[2]];
	const namespace = prefix === undefined ? undefined : context[prefix];
	if (typeof namespace !== "string") throw new Error(unboundPrefixRefusal(String(prefix), term));
	return `${namespace}${local}`;
}

/** Returns the IRI of a type's field or edge: its term, expanded through the namespaces the served context binds for the type. */
export const declaredFieldIri = (topology: THypermediaTopology, field: string): string => iriIn(namespacesOfType(topology), fieldTermOf(topology, field));

/** Returns the IRI that a text value of a property expands under, as the served context binds it: the path that the instance of `records` serves the values under, or else the vocabulary that the
 *  property declares. */
export function valueVocabOf(def: TPropertyDef | undefined, records: TRecordNamespace | undefined): string | undefined {
	const served = records === undefined || def === undefined ? undefined : servedUnder(relOf(def));
	return served === undefined ? propertyVocabOf(def) : new URL(served, records?.namespace).href;
}

/** The field of a type whose values are the classes its records state beside the type's own: the field, the name and the IRI of the class the type declares, and
 *  the vocabulary that a class's name is a term of. */
export const ClassFieldSchema = z.object({ field: z.string(), label: z.string(), declared: z.string().optional(), vocab: z.string() });
export type TClassField = z.infer<typeof ClassFieldSchema>;

/** Returns whether a property's values are classes of its record. */
const statesClasses = (def: Parameters<typeof propertyIriOf>[0]): boolean => propertyIriOf(def) === RDF_TYPE_TERM;

/** Returns the field of a type that states the classes of its records, where the type declares one. */
export function classFieldOf(topology: THypermediaTopology): TClassField | undefined {
	const [field, def] = Object.entries(topology.properties).find(([, stated]) => statesClasses(stated)) ?? [];
	const vocab = propertyVocabOf(def);
	if (field === undefined || vocab === undefined) return undefined;
	return { field, label: topology.persistedAs, vocab, ...(topology.type === undefined ? {} : { declared: iriIn(namespacesOfType(topology), topology.type) }) };
}

/** Text that is an IRI and can't be a compact IRI of a context: a URL, a URN or a DID. */
const OWN_IRI = /^(?:[a-z][a-z\d+.-]*:\/\/|(?:urn|did):)./i;

/**
 * Returns the IRI of the class a record states by `text`: the type's own name as the class the type declares, an IRI as itself, and any other text as a term of the
 * field's vocabulary.
 */
// C-DECISION: a party outside the instance can choose the text, as the issuer of a credential does. So text that names a type of this instance, by its name, as a
// compact IRI or by the type's IRI, is a term of the field's vocabulary too. Otherwise the text would state the record a member of a class whose records this
// instance alone writes. A character an IRI can't end with is percent-encoded, so two texts don't name one class, and `classTextOf` returns the text.
export function classIriOf({ label, declared, vocab }: TClassField, text: string): string {
	if (text === label && declared !== undefined) return declared;
	return OWN_IRI.test(text) && isIriText(text) && !text.startsWith(HAIBUN_NS) ? text : `${vocab}${iriEndOf(text)}`;
}

/** Returns the text that names the class `iri`, the inverse of `classIriOf`: an IRI that no other text names is its own text. */
export function classTextOf(classes: TClassField, iri: string): string {
	if (iri === classes.declared) return classes.label;
	const text = iri.startsWith(classes.vocab) ? segmentText(iri.slice(classes.vocab.length)) : undefined;
	return text !== undefined && classIriOf(classes, text) === iri ? text : iri;
}

/** Returns the name an IRI has in the context, the inverse of `iriIn`: a term of the haibun namespace by its bare name, a term of a
 *  namespace a prefix binds as a CURIE of the longest such namespace, and any other IRI as itself. */
export function nameIn(context: Record<string, unknown>, iri: string): string {
	const namespaces = Object.entries(context).filter((bound): bound is [string, string] => typeof bound[1] === "string" && /[#/]$/.test(bound[1]) && iri.startsWith(bound[1]));
	const [prefix, namespace] = namespaces.reduce<[string, string] | [undefined, ""]>((longest, bound) => (bound[1].length > longest[1].length ? bound : longest), [undefined, ""]);
	if (prefix === undefined || iri.length === namespace.length) return iri;
	return prefix === HAIBUN_PREFIX ? iri.slice(namespace.length) : `${prefix}:${iri.slice(namespace.length)}`;
}

/** The JSON Schema `type` of a field and the datatype of its values, for each type whose values the context coerces. */
const DATATYPE_BY_JSON_TYPE: Readonly<Record<string, string>> = /* @__PURE__ */ (() => ({ integer: XSD_INTEGER, boolean: XSD_BOOLEAN, object: JSON_LD_JSON }))();
/** The JSON Schema `format` of a text field and the datatype of its values. */
const DATATYPE_BY_FORMAT: Readonly<Record<string, string>> = /* @__PURE__ */ (() => ({ "date-time": XSD_DATE_TIME }))();

/** The keywords of a JSON Schema that restrict a value to a kind. A schema that states none of them takes any JSON. */
const KIND_KEYWORDS = ["type", "anyOf", "oneOf", "allOf", "enum", "const", "not", "$ref"] as const;

/** Returns the type the served context coerces a field's values to, as the field's JSON Schema states it: a date-time string as
 *  xsd:dateTime, an integer as xsd:integer, a boolean as xsd:boolean, and a structured value, a list of them, or any JSON as one JSON
 *  literal. A field that takes one of several schemas has the datatype that they share. A field of another kind, and a field that holds a
 *  list of plain values, don't coerce: a plain string is xsd:string, and a number that isn't an integer is a decimal or a double by its value. */
export function datatypeOfField(field: unknown): string | undefined {
	if (typeof field !== "object" || field === null) return undefined;
	const { type, format, anyOf, oneOf, items } = field as { type?: unknown; format?: unknown; anyOf?: unknown; oneOf?: unknown; items?: unknown };
	if (!KIND_KEYWORDS.some((keyword) => keyword in field)) return JSON_LD_JSON;
	const forms = anyOf ?? oneOf;
	if (Array.isArray(forms)) {
		const held = forms.filter((entry) => !(typeof entry === "object" && entry !== null && (entry as { type?: unknown }).type === "null"));
		const [shared, ...others] = new Set(held.map(datatypeOfField));
		return others.length === 0 ? shared : undefined;
	}
	if (typeof format === "string" && DATATYPE_BY_FORMAT[format] !== undefined) return DATATYPE_BY_FORMAT[format];
	if (type === "array") return datatypeOfField(items) === JSON_LD_JSON ? JSON_LD_JSON : undefined;
	return typeof type === "string" ? DATATYPE_BY_JSON_TYPE[type] : undefined;
}

/** Returns the properties of a type that each hold a JSON literal, by the type's JSON Schema. A document of a record states such a value as the record holds it. */
export const jsonFieldsOf = (properties: Readonly<Record<string, unknown>>, { properties: schemas }: { properties?: unknown }): ReadonlySet<string> =>
	new Set(Object.entries(schemas ?? {}).flatMap(([field, schema]) => (field in properties && datatypeOfField(schema) === JSON_LD_JSON ? [field] : [])));
