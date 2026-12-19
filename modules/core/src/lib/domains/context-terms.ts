/**
 * The terms of the served JSON-LD context: the context a feature declares a type by, the namespaces a type's terms expand through,
 * the term and the IRI of a type's field, and the checks that hold a type's declaration to the vocabularies it binds.
 */
import * as z from "zod";
import { NAMESPACE, XSD_BOOLEAN, XSD_DATE_TIME, XSD_INTEGER } from "./vocabularies.js";
import { DeclaredLevelsSchema, edgeRelOf, fieldIri, HAIBUN_NS, HAIBUN_PREFIX, LinkRelations, propertyIriOf, topologyEdges, type THypermediaTopology } from "./resources.js";
import { relOf } from "./type-fields.js";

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

/** The refusal of fields named as a prefix the served @context binds for the type. */
export const fieldsPrefixNamedRefusal = (label: string, domainKey: string, named: string[]): string =>
	`${persistedDomainNamed(label, domainKey)} has fields named ${named.join(", ")}, which are also namespace prefixes in the served @context, so each field's term would replace that prefix's namespace. Rename each field`;

/** The refusal of a property that maps to `tag` where a relation is named for the property. */
export const tagUnclaimedRefusal = (label: string, domainKey: string, field: string, named: { rel: string; uri: string }): string =>
	`${persistedDomainNamed(label, domainKey)} maps property "${field}" to "${LinkRelations.TAG.rel}", but a relation named "${named.rel}" (${named.uri}) exists for a property of that name. Map "${field}" to "${named.rel}"`;

/** The refusal of a term whose CURIE prefix the type does not bind to a namespace. */
export const prefixUnboundRefusal = (label: string, domainKey: string, where: string, term: string, prefix: string): string =>
	`${persistedDomainNamed(label, domainKey)} ${where} uses "${term}", but the prefix "${prefix}:" has no namespace. Declare it in topology.namespaces so that the served @context can resolve it`;

/** Throws where a schema field isn't a property or an edge of the topology. The store holds such a field and serves it
 *  without a term. */
export function assertFieldsNamed(label: string, domainKey: string, topology: THypermediaTopology, fields: string[]): void {
	const unnamed = fields.filter((field) => topology.properties[field] === undefined && topology.edges?.[field] === undefined);
	if (unnamed.length > 0) throw new Error(fieldsUnnamedRefusal(label, domainKey, unnamed));
}

/** Refuses a field named as a prefix the served context binds for the type, since the field's term would replace the prefix's
 *  namespace and every term of the prefix would then expand wrongly. */
export function assertFieldsApartFromPrefixes(label: string, domainKey: string, topology: THypermediaTopology, fields: string[]): void {
	const prefixes = namespacesOfType(topology);
	const named = fields.filter((field) => prefixes[field] !== undefined);
	if (named.length > 0) throw new Error(fieldsPrefixNamedRefusal(label, domainKey, named));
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
	for (const [where, term] of claims) {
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
 *  haibun namespace. Throws where a CURIE's prefix isn't bound in the context. */
export function iriIn(context: Record<string, unknown>, term: string): string {
	if (ABSOLUTE_IRI.test(term)) return term;
	const curie = CURIE.exec(term);
	const [prefix, local] = curie === null ? [HAIBUN_PREFIX, term] : [curie[1], curie[2]];
	const namespace = prefix === undefined ? undefined : context[prefix];
	if (typeof namespace !== "string") throw new Error(unboundPrefixRefusal(String(prefix), term));
	return `${namespace}${local}`;
}

/** Returns the IRI of a type's field or edge: its term, expanded through the namespaces the served context binds for the type. */
export const declaredFieldIri = (topology: THypermediaTopology, field: string): string => iriIn(namespacesOfType(topology), fieldTermOf(topology, field));

/** Returns the name an IRI has in the context, the inverse of `iriIn`: a term of the haibun namespace by its bare name, a term of a
 *  namespace a prefix binds as a CURIE of the longest such namespace, and any other IRI as itself. */
export function nameIn(context: Record<string, unknown>, iri: string): string {
	const namespaces = Object.entries(context).filter((bound): bound is [string, string] => typeof bound[1] === "string" && /[#/]$/.test(bound[1]) && iri.startsWith(bound[1]));
	const [prefix, namespace] = namespaces.reduce<[string, string] | [undefined, ""]>((longest, bound) => (bound[1].length > longest[1].length ? bound : longest), [undefined, ""]);
	if (prefix === undefined || iri.length === namespace.length) return iri;
	return prefix === HAIBUN_PREFIX ? iri.slice(namespace.length) : `${prefix}:${iri.slice(namespace.length)}`;
}

/** The JSON Schema `type` of a field and the datatype of its values, for each type whose values the context coerces. */
const DATATYPE_BY_JSON_TYPE: Readonly<Record<string, string>> = /* @__PURE__ */ (() => ({ integer: XSD_INTEGER, boolean: XSD_BOOLEAN }))();
/** The JSON Schema `format` of a text field and the datatype of its values. */
const DATATYPE_BY_FORMAT: Readonly<Record<string, string>> = /* @__PURE__ */ (() => ({ "date-time": XSD_DATE_TIME }))();

/** Returns the datatype the served context coerces a field's values to, as the field's JSON Schema states it: a date-time string
 *  as xsd:dateTime, an integer as xsd:integer and a boolean as xsd:boolean. A field of another kind, and a field that holds a
 *  list, don't coerce: a plain string is xsd:string, and a number that isn't an integer is a decimal or a double by its value. */
export function datatypeOfField(field: unknown): string | undefined {
	if (typeof field !== "object" || field === null) return undefined;
	const { type, format, anyOf } = field as { type?: unknown; format?: unknown; anyOf?: unknown };
	if (Array.isArray(anyOf)) {
		const held = anyOf.filter((entry) => !(typeof entry === "object" && entry !== null && (entry as { type?: unknown }).type === "null"));
		return held.length === 1 ? datatypeOfField(held[0]) : undefined;
	}
	if (typeof format === "string" && DATATYPE_BY_FORMAT[format] !== undefined) return DATATYPE_BY_FORMAT[format];
	return typeof type === "string" ? DATATYPE_BY_JSON_TYPE[type] : undefined;
}
