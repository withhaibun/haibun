/**
 * Hypermedia concern catalog, canonical contract between server and SPA.
 *
 * Grounded in ActivityStreams / JSON-LD. Derived entirely from getConcerns domains with TDomainTopology: one declaration drives
 * CRUD, JSON-LD context, and UI behaviour. This module holds the concern catalog and its builder, the queryable fields of a type,
 * the type a JSON-LD context declares, the rel-to-field lookup, a record's title and the served JSON-LD context. It re-exports
 * the modules that declare the parts these read.
 *
 * StepDiscovery (the show steps step) embeds a ConcernCatalog so any client (shu, MCP, ...)
 * receives machine-readable hypermedia metadata without a separate RPC call.
 */

import * as z from "zod";
import { IdentityFormSchema, namedByItself } from "./record-identity.js";
import { ConcernTargetSchema, type TConcernTargetDeclaration } from "./domain-definition.js";
import { JSON_LD_JSON, RDFS_CLASS, hbnTerm, RDF_PROPERTY, RDF_TYPE_TERM, XSD_BOOLEAN, XSD_DATE, XSD_DATE_TIME, XSD_DECIMAL, XSD_DOUBLE, XSD_INTEGER } from "./vocabularies.js";
import {
	CLASS_LABEL,
	DOMAIN_PERSISTED_TYPE,
	declaredEdgeRel,
	edgeRanges,
	edgeRelOf,
	GeneratedAtTimeTextSchema,
	getRelRange,
	REL_RANGE,
	IncomingTallySchema,
	AccessLevelSchema,
	IndexViewSchema,
	isPersisted,
	levelsOf,
	LinkRelations,
	OfferedCallSchema,
	PersistedVertexSchema,
	namesParty,
	REL_CONTEXT,
	sortFieldOf,
	statesGenerated,
	topologyEdges,
	PROVENANCE_RELS,
	type THypermediaTopology,
	type TRecordNamespace,
	type TRegisteredDomain,
	type TRel,
} from "./resources.js";
import { HOLDING } from "./holding.js";
import { hypermediaDomainMap, refTargetOf } from "./domains.js";
import { jsonSchemaFor } from "./json-schema-of.js";
import { unwrap, unwrapToShape, zodTypeLabel } from "./zod-unwrap.js";
import { ellipsize } from "./util.js";
import { plainText } from "./markdown-parser.js";
import { MEDIA_TYPE } from "./media-types.js";
import { DEFAULT_SORT_ORDER, mediaTypeOfDef, relOf, SORT_ORDER } from "./type-fields.js";
import { isSubPropertyOf } from "./link-relations.js";
import { assertColumnsFree } from "./declared-names.js";
import { coordinateFieldsOf, isVocabularyEdge, QuerySurfaceSchema, REACHED_BY, SPATIAL_CELL_FIELD, type TQuerySurface, type TReachedBy } from "./query-surface.js";
import { assertIndexView, assertInputTypes, assertLinkedFrom, assertTallies } from "./concern-tallies.js";
import { statedLandings } from "./type-groups.js";
import {
	assertBoundPrefixes,
	assertFieldsNamed,
	assertTagUnclaimed,
	assertTermsDistinct,
	classFieldOf,
	ClassFieldSchema,
	fieldTermOf,
	persistedDomainNamed,
	STANDARD_NAMESPACES,
	datatypeOfField,
	valueVocabOf,
	type THypermediaContext,
} from "./context-terms.js";
import {
	DISPLAY_LABEL_EXPLICIT,
	DISPLAY_LABEL_SHARED,
	DISPLAY_LABEL_WEAK,
	displayLabelOf,
	holdsJsonDocument,
	jsonDocumentTitle,
	linkedBodyContents,
	MAX_DISPLAY_LABEL_LEN,
	resolveDeclaredLabel,
	resolveFromCandidates,
	shortestBody,
	statedMediaOf,
	type TDeclaredTitle,
	titledByOf,
	type TTitledBy,
} from "./title-sources.js";
import { PRINCIPAL_LABEL } from "./record-labels.js";
import { endingOf, retentionOf, type ResourceRels, type TEnding, uniqueFieldsOf } from "./resource-rels.js";

export * from "./type-fields.js";
export { assertDeclaredEdge, holdsEdge, isVocabularyEdge, pointsThrough, QuerySurfaceSchema, REACHED_BY, reachedBy, type TQuerySurface } from "./query-surface.js";
export { landingTypeOf, TYPE_GROUP, typeGroupOf, typeGroupsOf, type TTypeGroup, type TTypeGroupKey } from "./type-groups.js";
export {
	cardReadsOf,
	cardSlotsOf,
	primaryFieldsOf,
	REPLIES_TALLY_LABEL,
	reachesItsType,
	tallyEdgesOf,
	tallyEdgesReaching,
	talliesOf,
	THREAD_ORDER,
	threadEdgesOf,
	type TCardConcern,
} from "./concern-tallies.js";
export * from "./call-links.js";
export * from "./counted-pages.js";
export {
	declaredFieldIri,
	fieldTermOf,
	HypermediaContextSchema,
	iriIn,
	JSON_LD_KEYWORD,
	nameIn,
	namespacesOfType,
	type THypermediaContext,
	type TLinkedData,
} from "./context-terms.js";
export { jsonDocumentTitle, MAX_DISPLAY_LABEL_LEN, TITLE_RELS, type TDeclaredTitle, titledByOf, type TTitledBy } from "./title-sources.js";
export { type ResourceRels, type TEnding, uniqueFieldsOf } from "./resource-rels.js";
import {
	MAKER,
	sourcedRel,
	type TDeclaredEdges,
	contentFieldsOf,
	edgeReach,
	hostOnlyFieldsOf,
	idNamesNode,
	PROPERTY_HOLDS,
	isOpenRange,
	type TEdgeDef,
	type TMaker,
	type TPropertyDef,
	engineFieldsOf,
} from "./domain-topology.js";
export { edgeReach, isOpenRange } from "./domain-topology.js";

/** The kind of a field its schema types as a date. */
const DATE_KIND = "date";
/** Schema field kinds that are queryable by their nature, bounded values a store can index and compare.
 *  A string is queryable only as a CONTEXT facet, never from its type. */
const BOUNDED_PRIMITIVE_KINDS = new Set(["number", "int", "boolean", DATE_KIND, "enum", "literal"] as const);
export type TBoundedPrimitiveKind = typeof BOUNDED_PRIMITIVE_KINDS extends Set<infer K> ? K : never;

/** The refusal of a type whose startTime properties are several, with no defaultSort to choose the one its time is read from. */
export const startTimeAmbiguousRefusal = (persistedAs: string, started: string[]): string =>
	`${persistedAs} declares ${started.join(", ")}, each a kind of startTime. Set defaultSort to the one that gives when a record happened`;

/** The refusal of a field for the time of generation on a type whose records core derives from the declarations, which nothing generated at a time. */
export const generatedAtDerivedRefusal = (label: string, domainKey: string, field: string): string =>
	`persisted domain "${label}" (${domainKey}) declares "${field}" as when each record was generated, and its records are derived from the declarations. Leave the field out`;

/** The refusal of a generatedAtTime field whose schema accepts a missing value, so a record could be stored without its time. */
export const generatedAtOptionalRefusal = (label: string, domainKey: string, field: string): string =>
	`${persistedDomainNamed(label, domainKey)} generatedAtTime field "${field}" accepts a missing value. Declare it required, without .optional() or .default()`;

/** The refusal of a type that declares both instrumentation and configuration, which are two groups a type is in one of. */
export const instrumentationAndConfigurationRefusal = (label: string, domainKey: string): string =>
	`${persistedDomainNamed(label, domainKey)} declares both instrumentation and configuration; a type is in one group, so declare one`;

/** The refusal of a displayLabel that names neither a property nor an edge of the type. */
export const displayLabelUnknownRefusal = (label: string, domainKey: string, displayLabel: string): string =>
	`${persistedDomainNamed(label, domainKey)} declares displayLabel "${displayLabel}", which isn't one of its properties or edges`;

/** The refusal of a holding whose `by` is neither an edge of the type nor its id, so it names nobody. */
export const holderUnknownRefusal = (label: string, domainKey: string, by: string): string =>
	`${persistedDomainNamed(label, domainKey)} declares that ${by} names who holds a record, which is neither one of its edges nor its id field`;

/** The refusal of an instrumentation type whose status field the countedBy list leaves out, so its counts would not show how records ended. */
export const statusUncountedRefusal = (type: string, status: string): string =>
	`${type} has its status in ${status} but doesn't list it in countedBy, so the counts kept for the records that retention removes wouldn't show how those records ended. Add ${status} to its countedBy`;

/** The refusal of a retention that maps no property to a rel it needs, which names the rel. */
export const retentionUnmappedRefusal = (type: string, rel: string): string => `${type} declares retention by actionStatus, and doesn't map a property to ${rel}`;

/** The refusal of a lookup of a type the registry doesn't declare, which names what the lookup needed the type to declare. */
export const undeclaredResourceTypeRefusal = (type: string, consequence: string): string => `${type} isn't a declared resource type, so it ${consequence}; declare the type`;

/** The refusal of a type `type` that the registry doesn't declare, so it has no id field. */
export const undeclaredIdFieldRefusal = (type: string) => `${type} isn't a declared resource type, so it doesn't have an id field; declare the type`;

/** THE classification of a schema field's queryable kind (wrapper-unwrapped; a safe-int number reports "int").
 *  Consumers that must match, the offered surface here and a store's column mapping, all read this one function. */
export function boundedPrimitiveKind(field: z.ZodType): TBoundedPrimitiveKind | undefined {
	const { inner } = unwrap(field);
	const def = (inner as { _zod?: { def?: { type?: string; format?: string } } })._zod?.def;
	if (def?.type === "number" && def.format === "safeint") return "int";
	return def?.type !== undefined && (BOUNDED_PRIMITIVE_KINDS as Set<string>).has(def.type) ? (def.type as TBoundedPrimitiveKind) : undefined;
}

/** The refusal of a persisted type whose schema is a `kind` of schema, rather than an object of its fields. */
export const schemaNotObjectRefusal = (kind: string): string => `a persisted type's schema must be an object of its fields, and this schema is a ${kind}`;

/** A persisted type's fields as its schema declares them, and empty where it doesn't declare a schema. Throws where the schema
 *  isn't an object, since its fields would otherwise read as none. */
function schemaShape(schema: z.ZodType | undefined): Record<string, z.ZodType> {
	if (schema === undefined) return {};
	const shape = unwrapToShape(schema);
	if (shape === null) throw new Error(schemaNotObjectRefusal(String(zodTypeLabel(schema))));
	return shape;
}

/** The queryable surface of a persisted type, from its declaration alone: declared sortColumns, CONTEXT facets,
 *  the GENERATED_AT_TIME field, the field that states when what a record records happened (`validTimeFieldOf`), which places it in a
 *  window of time, and bounded primitive schema fields. The identifier is excluded: an id
 *  dereferences, it is not searched. Every layer that offers or accepts field queries reads this one derivation,
 *  so what a client is offered is what a store accepts. */
export function queryableFields(domain: { schema: z.ZodType | undefined; topology: THypermediaTopology }): string[] {
	const topology = domain.topology;
	const out = new Set<string>(topology.sortColumns === undefined ? [] : Object.keys(topology.sortColumns));
	for (const [field, def] of Object.entries(topology.properties)) {
		const rel = relOf(def);
		if (rel === LinkRelations.CONTEXT.rel || rel === LinkRelations.GENERATED_AT_TIME.rel) out.add(field);
	}
	const validTime = validTimeFieldOf(topology);
	if (validTime !== undefined) out.add(validTime);
	for (const [field, zodField] of Object.entries(schemaShape(domain.schema))) if (boundedPrimitiveKind(zodField) !== undefined) out.add(field);
	const coords = coordinateFieldsOf(Object.fromEntries(Object.entries(topology.properties).map(([field, def]) => [field, relOf(def)])), topology.persistedAs);
	if (coords !== undefined) out.add(SPATIAL_CELL_FIELD);
	for (const field of [topology.id, ...hostOnlyFieldsOf(topology.properties)]) out.delete(field);
	return [...out].sort();
}

/** The field that states when what a record records happened: the declared `defaultSort`, else the one property whose rel is
 *  beneath `startTime`, else `generatedAtTime`, the time the record was written, and undefined for a type whose records state none
 *  (`statesGenerated`). A type with several properties beneath
 *  `startTime` and no `defaultSort` is refused, so its time doesn't depend on the order its properties are declared in. */
export function validTimeFieldOf(topology: THypermediaTopology): string | undefined {
	if (topology.defaultSort !== undefined) return topology.defaultSort;
	const started = Object.entries(topology.properties).flatMap(([field, def]) => (isSubPropertyOf(relOf(def), LinkRelations.START_TIME.rel) ? [field] : []));
	if (started.length > 1) throw new Error(startTimeAmbiguousRefusal(topology.persistedAs, started));
	return started[0] ?? (statesGenerated(topology) ? LinkRelations.GENERATED_AT_TIME.rel : undefined);
}

/** When what a record records happened: the value of its type's `validTimeField`, else its `generatedAtTime`, and undefined
 *  for a record that states neither. A record whose type's time field is optional and that doesn't state it is placed by when it was written. */
export function validTimeOf(record: Readonly<Record<string, unknown>>, validTimeField: string | undefined): string | undefined {
	const at = (validTimeField === undefined ? undefined : record[validTimeField]) ?? record[LinkRelations.GENERATED_AT_TIME.rel];
	return typeof at === "string" ? at : at instanceof Date ? at.toISOString() : undefined;
}

/** The fields a read of a persisted type may order its records by, which each store accepts and refuses another: its declared
 *  `sortColumns`, each field its schema types as a date, which places a record in time, the field it orders by where a read doesn't
 *  state one, and `generatedAtTime`. A number or a flag that a filter compares is outside the set
 *  unless the type declares a sort column for it. */
export function sortableFields({ schema, topology }: { schema: z.ZodType | undefined; topology: THypermediaTopology }): string[] {
	const dated = Object.entries(schemaShape(schema)).flatMap(([field, zodField]) => (boundedPrimitiveKind(zodField) === DATE_KIND ? [field] : []));
	const declared = Object.keys(topology.sortColumns === undefined ? {} : topology.sortColumns);
	return [...new Set([...declared, ...dated, sortFieldOf(topology), LinkRelations.GENERATED_AT_TIME.rel])].sort();
}

/**
 * Returns the persisted type a record names through a field whose declared range (`topology.ranges`) is the persisted
 * types, or through an edge field that reaches one Class, or undefined where the record doesn't name one. A Class record names the type it describes. Throws where a
 * record names more than one type.
 */
export function typeDescribedBy(domains: Record<string, TRegisteredDomain>, label: string, record: Record<string, unknown>): string | undefined {
	const declared = hypermediaDomainMap(domains);
	const { ranges, edges } = declared.get(label)?.topology ?? {};
	const typeFields = [
		...Object.entries(ranges ?? {}).flatMap(([field, range]) => (range === DOMAIN_PERSISTED_TYPE ? [field] : [])),
		...Object.entries(edges ?? {}).flatMap(([field, { range }]) => (range === CLASS_LABEL ? [field] : [])),
	];
	const named = typeFields.map((field) => record[field]).filter((value): value is string => typeof value === "string" && declared.has(value));
	if (named.length > 1) throw new Error(`a ${label} record refers to the types ${named.join(", ")}, and it can describe the records of only one type`);
	return named[0];
}

/**
 * The rels naming what a record is about, who controls it and what context it states. A reader names one of those, or
 * a party the record involves (`INVOLVING_RELS`), when they search.
 *
 * An allowlist rather than a list of exceptions: a rel added later states a new kind of value, and a search reading
 * every rel it doesn't yet exclude would read that one. Times, a level, a place in a run and a media type each name
 * something about a record rather than its subject, and `tag` names a value that is only a value, so a search
 * reading any of them returns every record carrying the value named.
 *
 * C-DECISION: a concept's `prefLabel` is its name, and the address a capability permits its actions at, its `invocationTarget`, is what the capability is
 * about, so a reader finds each record by the words its title shows.
 *
 * `identifier` is absent. A type's identifier holds a handle a reader knows a record by, such as an address, and holds a
 * handle the system generated, such as a record's own sequence id. A search reading it returns, for an ordinary term,
 * every record of the type that requested it, since every record of a type carries ordinary words in its generated handle.
 * Separating the two needs a type to state which kind its identifier holds, which a topology doesn't state.
 */
const SEARCHED_RELS: ReadonlySet<string> = new Set([
	LinkRelations.NAME.rel,
	LinkRelations.PREF_LABEL.rel,
	LinkRelations.CONTENT.rel,
	LinkRelations.CONTROLLER.rel,
	LinkRelations.CONTEXT.rel,
	LinkRelations.INVOCATION_TARGET.rel,
]);
/** The relations beneath which a relation names whom a record involves: the party it is attributed to, and the party it is for. */
const INVOLVING_RELS: readonly string[] = [LinkRelations.WAS_ATTRIBUTED_TO.rel, LinkRelations.TO_ACTOR.rel];
/** Whether a text search reads a field that `rel` classifies. */
const isSearchedRel = (rel: string): boolean => SEARCHED_RELS.has(rel) || INVOLVING_RELS.some((involving) => isSubPropertyOf(rel, involving));

/** Whether a schema field holds text: a string, or a list of strings such as a message's recipients. A bounded value
 *  reports its own kind, so a date, an enum and a literal each report that rather than a string, and only a field a
 *  reader could name part of reports text. */
function isTextField(field: z.ZodType): boolean {
	const { inner } = unwrap(field);
	return inner instanceof z.ZodArray ? isTextField(inner.element as z.ZodType) : zodTypeLabel(inner) === "string";
}

/**
 * The fields of a persisted type a text search reads, from its declaration alone: the text properties, and the text fields that
 * name their edge's targets by id, whose rel names what a record is about, who it involves and what context it states. A field
 * declaring one of those rels and holding a bounded value is left out, since a reader names part of a value and a bounded value is
 * compared whole.
 */
export function searchableFields(domain: { schema: z.ZodType | undefined; topology: THypermediaTopology }): string[] {
	const shape = schemaShape(domain.schema);
	const properties = Object.entries(domain.topology.properties).map(([field, def]) => ({ field, rel: relOf(def) }));
	const edgeFields = Object.entries(topologyEdges(domain.topology))
		.filter(([field]) => shape[field] !== undefined)
		.map(([field, def]) => ({ field, rel: edgeRelOf(field, def) }));
	const searched = [...properties, ...edgeFields].filter(({ field, rel }) => rel !== undefined && isSearchedRel(rel) && (shape[field] === undefined || isTextField(shape[field])));
	return searched.map(({ field }) => field).sort();
}

/** The values of each field a type's schema states as an enum, by the field: the choices a filter offers for the field without reading a record. */
export function enumValuesOf(schema: z.ZodType | undefined): Record<string, string[]> {
	return Object.fromEntries(
		Object.entries(schemaShape(schema)).flatMap(([field, zodField]) => {
			const { inner } = unwrap(zodField);
			return inner instanceof z.ZodEnum ? [[field, inner.options.map(String)]] : [];
		}),
	);
}

/** Which primitive reaches each property of a type, and the type at which each of its relations points. A property reached two
 *  ways states both. A filter compares the id field, as a prefix of an id reads the records it names. */
export function querySurface(domain: { schema: z.ZodType | undefined; topology: THypermediaTopology }): TQuerySurface {
	const reached: Array<[string, TReachedBy]> = [
		...[...queryableFields(domain), domain.topology.id].map((field): [string, TReachedBy] => [field, REACHED_BY.filter]),
		...searchableFields(domain).map((field): [string, TReachedBy] => [field, REACHED_BY.search]),
	];
	const properties = Object.fromEntries([...Map.groupBy(reached, ([field]) => field)].map(([field, held]) => [field, held.map(([, by]) => by)]));
	const label = domain.topology.persistedAs;
	const edges = Object.entries(topologyEdges(domain.topology));
	const references = Object.fromEntries(edges.map(([relation, edge]) => [relation, edgeRanges(edge)]));
	const rels = Object.fromEntries(edges.map(([relation, edge]) => [relation, declaredEdgeRel(label, relation, edge)]));
	return QuerySurfaceSchema.parse({ label, properties, references, rels });
}

/** A rel's declared `rdfs:subPropertyOf` parent(s) (the canonical LinkRelations declaration), mapped to their term
 *  strings; undefined when the rel doesn't declare one. Mirrors the `subClassOf` lookup the type node emits, so a served
 *  JSON-LD context carries the genuine rel hierarchy (e.g. `schema:author rdfs:subPropertyOf hbn:inRoleOf`). */
function subPropertyOfRel(rel: string): string | string[] | undefined {
	for (const entry of Object.values(LinkRelations)) {
		if (entry.rel === rel) return (entry as { subPropertyOf?: string | string[] }).subPropertyOf;
	}
	return undefined;
}

// ============================================================================
// Schemas  (Zod → TypeScript, Zod → JSON Schema, single source of truth)
// ============================================================================

const relValues = Object.values(LinkRelations).map((lr) => lr.rel) as [string, ...string[]];
export const RelSchema = z.enum(relValues);

/** A field of a type: its term, its relation, and, where it holds a text, the text's media type and the kind of the Body that holds it, unless that is the default one. */
/** Who states the party a field names, where it names one (`TMaker`): a view shows the source of one that a source states beside it. */
const MakerSchema = z.enum(MAKER).optional();
/** Whether the instance alone states a property or an edge as it writes or reads a record, so a form doesn't offer it: one its type marks `writtenByEngine`, and of the edges,
 *  the activity that wrote the record's first version and its latest, the record's writer, what actuality observed, and an edge a read composes. */
const InstanceStatesSchema = z.literal(true).optional();
const PropertyConcernSchema = z.object({
	term: z.string(),
	rel: RelSchema,
	mediaType: z.string().optional(),
	kind: z.string().optional(),
	instanceStates: InstanceStatesSchema,
	maker: MakerSchema,
});
type TPropertyConcern = z.infer<typeof PropertyConcernSchema>;

/** An outgoing edge with its vocabulary term, classifying rel, and target persisted label. A consumer-declared edge
 *  carries its genuine term (the TEdgeDef iri) under an upper-ontology rel; `rolePriority` orders actor edges. */
const EdgeConcernSchema = z.object({
	term: z.string(),
	rel: RelSchema,
	/** The types at which the edge may point. */
	targets: z.array(z.string()).min(1),
	/** Whether the edge's range is open (`Resource`), so its target is a record of any type or an IRI no type holds. A read of an open
	 *  relation names its target as Type:id, or as an absolute IRI that the record states as the relation's field. */
	open: z.boolean(),
	rolePriority: z.number().optional(),
	/** Declared display phrase for the edge (rdfs:label), e.g. a consumer's "Issued by". */
	label: z.string().optional(),
	/** The noun a party displays under when it is this edge's TARGET: `X issuer→ P` makes P an "Issuer". Declared
	 *  beside the edge that confers the role, so a view reads what a party is called rather than holding a list. */
	roleNoun: z.string().optional(),
	/** Whether the edge's target is part of the record, reaches a record the store may not hold, or is the record's one target of
	 *  the relation, as the topology declares it. A page writes by them as the instance does. */
	owns: z.literal(true).optional(),
	reference: z.boolean().optional(),
	functional: z.literal(true).optional(),
	instanceStates: InstanceStatesSchema,
	maker: MakerSchema,
});
export type TEdgeConcern = z.infer<typeof EdgeConcernSchema>;

/** Complete hypermedia description of a persisted type. */
const HypermediaConcernSchema = z.object({
	domainKey: z.string(),
	label: z.string(),
	idField: z.string(),
	/** Set where a published context the type conforms to names a record by its id field, so a document states the id as `@id` alone. */
	idNamesNode: z.literal(true).optional(),
	/** What identifies a record of the type, as its topology declares it. A create that states the fields of a form writes the record under the id they give. */
	identity: z.tuple([IdentityFormSchema], IdentityFormSchema).readonly(),
	/** ActivityStreams @type  e.g. "as:Note" */
	asType: z.string().optional(),
	/** The classes this type states it is a kind of (`topology.subClassOf`), by which a client finds the type of a contract. */
	subClassOf: z.array(z.string()),
	/** The field that states the classes of a record beside the type's own, where the type declares one. */
	classes: ClassFieldSchema.optional(),
	/** JSON Schema derived from the Zod domain schema at registration time. */
	jsonSchema: z.record(z.string(), z.unknown()),
	properties: z.record(z.string(), PropertyConcernSchema),
	edges: z.record(z.string(), EdgeConcernSchema).default({}),
	/** The values of each field the type's schema states as an enum, by the field, which a filter offers as the choices of a sub-search. */
	enums: z.record(z.string(), z.array(z.string())),
	/** Fields the server will accept as query filters (the topology's sortColumns). */
	queryable: z.array(z.string()).default([]),
	/** The fields a read may order the type's records by (`sortableFields`), which a store accepts and refuses another. */
	sortable: z.array(z.string()),
	/** The order of a read that doesn't state one: the type's default sort field, descending. */
	defaultOrder: z.object({ field: z.string(), order: z.enum(SORT_ORDER) }).strict(),
	/** The levels at which the type declares its records (`levelsOf`): the one level each record is expected to state, or each level
	 *  a record may state. A view derives the access it expects of a record from them. */
	accessLevels: z.array(AccessLevelSchema).min(1),
	/** The field carrying the type's VALID time, when the thing happened in the world (an email's received time, a
	 *  file's own date; the declared defaultSort), as distinct from generatedAtTime, its INDEXED time. Every time-aware
	 *  consumer reads this one derivation, so an individual places by its own time unless a reader requests indexed time. Absent for a
	 *  type whose records state no time (`statesGenerated`). */
	validTimeField: z.string().optional(),
	/** The property or edge that titles this type (`topology.displayLabel`): a property by its value, an edge by the
	 *  title of the record at which it points. Absent for a type titled by the cross-domain rdfs:label / as:name / content. */
	displayLabel: z.string().optional(),
	/** The content field whose text names each record (`topology.nameFrom`), so a view that shows the text doesn't repeat the name. */
	nameFrom: z.string().optional(),
	/** True when declared at runtime (`declare type`) vs by a compiled stepper. */
	declared: z.boolean().default(false),
	/** True when the type records actuality itself (`topology.instrumentation`), which a view hides by default. */
	instrumentation: z.boolean().default(false),
	/** True when the type's records state how the deployment is set up (`topology.configuration`), which a view hides by default. */
	configuration: z.boolean(),
	/** True when the type keeps each text an edit replaces (`topology.keepsRevisions`), so a page offers to edit its text with others: a page that was offline
	 *  reads from the kept texts what another write changed. */
	keepsRevisions: z.boolean(),
	/** True when saving an edit of a record of the type that was sent makes a new record that replies where it did (`topology.forksWhenSent`), so a page names the action `Fork`. */
	forksWhenSent: z.boolean(),
	/** The category of what a caller holds by the type's records (`topology.holding`), where the type declares it, so a view of what is held follows the type. */
	holding: z.enum(HOLDING).optional(),
	/** UI metadata: slot, component, JS source, etc. */
	ui: z.record(z.string(), z.unknown()).optional(),
	/** The calls each record of the type offers (`topology.links`), by the rel that names each, which a client follows by its step. */
	links: z.record(z.string(), OfferedCallSchema),
	/** The domain's human description, surfaced so the client can show what a type is. */
	description: z.string(),
	/** How the index shows the type's records (`topology.index`), where the type declares it. */
	index: IndexViewSchema.optional(),
	/** The tallies the type declares (`topology.incomingTallies`); `talliesOf` adds the replies of a type that threads. */
	incomingTallies: z.array(IncomingTallySchema),
});
export type THypermediaConcern = z.infer<typeof HypermediaConcernSchema>;

/**
 * Reference-domain concern: a non-persisted composite whose `topology.ranges.id`
 * points at a persisted domain. The client uses this to recognise inputs that
 * should render as a persisted-individual picker instead of a typed-from-scratch composite.
 * Built by `individualRefDomain(refKey, targetKey, id, description)` in `domains.ts`.
 */
const ReferenceConcernSchema = z.object({ refDomain: z.string(), targetDomain: z.string(), targetPersistedAs: z.string().optional() });
type TReferenceConcern = z.infer<typeof ReferenceConcernSchema>;

/** The types of a running server, as the step definitions state them to a caller: the persisted types and the reference domains. */
export const TypeCatalogSchema = z.object({ persisted: z.record(z.string(), HypermediaConcernSchema), references: z.record(z.string(), ReferenceConcernSchema).default({}) });
export type TTypeCatalog = z.infer<typeof TypeCatalogSchema>;

/** All concerns of a running server: its types, and the page targets the steppers declare, by each target's concern. The server alone reads the
 *  targets, to find a page's elements, so no caller is sent them. */
export const ConcernCatalogSchema = TypeCatalogSchema.extend({ targets: z.record(z.string(), ConcernTargetSchema) });
export type TConcernCatalog = z.infer<typeof ConcernCatalogSchema>;

// ============================================================================
// Builder
// ============================================================================

/** Returns who states the party a property or an edge names, as a concern states it. */
const makerOf = (def: TPropertyDef | TEdgeDef): { maker?: TMaker } => (typeof def === "object" && "maker" in def && def.maker !== undefined ? { maker: def.maker } : {});

/** Whether the instance states an edge of a type itself (`InstanceStatesSchema`), as it states the principal that writes a record. A writer of another type, such as an actor, states itself. */
const instanceStates = ({ composed, maker, observesActuality, range }: TEdgeDef, rel: string): boolean =>
	composed === true ||
	(maker === MAKER.writer && [range].flat().some((label) => label === PRINCIPAL_LABEL || isOpenRange(label))) ||
	observesActuality === true ||
	PROVENANCE_RELS.has(rel) ||
	rel === LinkRelations.WAS_STATED_BY.rel;

/** Refuses a type whose records state when they were generated and that doesn't declare one required field for it, and a type whose records
 *  state no such time (`statesGenerated`) and that declares a field for it. */
function assertGeneratedField(domainKey: string, topology: THypermediaTopology, fields: readonly string[], shape: Readonly<Record<string, z.ZodType>>): void {
	const [label, rel] = [topology.persistedAs, LinkRelations.GENERATED_AT_TIME.rel];
	const [field, ...further] = fields;
	if (!statesGenerated(topology)) {
		if (field !== undefined) throw new Error(generatedAtDerivedRefusal(label, domainKey, field));
		return;
	}
	if (field === undefined) throw new Error(`persisted domain "${label}" (${domainKey}) doesn't have a property with rel "${rel}"`);
	if (further.length > 0)
		throw new Error(`persisted domain "${label}" (${domainKey}) declares ${fields.length} properties with rel "${rel}": ${fields.join(", ")}; expected exactly one`);
	const fieldSchema = shape[field];
	if (!fieldSchema) throw new Error(`persisted domain "${label}" (${domainKey}) maps generatedAtTime rel to "${field}" but the schema doesn't have that field`);
	if (fieldSchema.safeParse(undefined).success) throw new Error(generatedAtOptionalRefusal(label, domainKey, field));
}

/**
 * Build a ConcernCatalog from world.domains after getConcerns has run.
 * Non-persisted domains (without topology.persistedAs) are skipped.
 * Persisted domains are validated: id, properties, and valid rels are required. Each schema field is a property or an
 * edge, and a property doesn't map to `tag` where a relation is named for it.
 */
export function buildConcernCatalog(domains: Record<string, TRegisteredDomain>, declaredTargets: readonly TConcernTargetDeclaration[]): TConcernCatalog {
	const persisted: Record<string, THypermediaConcern> = {};

	for (const [domainKey, domain] of Object.entries(domains)) {
		if (!isPersisted(domain.topology)) continue;
		const topology = domain.topology;
		const label = topology.persistedAs;

		if (!topology.id) throw new Error(`persisted domain "${label}" (${domainKey}) is missing required "id" field`);
		if (Object.keys(topology.properties).length === 0) throw new Error(`persisted domain "${label}" (${domainKey}) doesn't have properties`);

		const propertiesByRel = new Map([...Map.groupBy(Object.entries(topology.properties), ([, def]) => relOf(def))].map(([rel, held]) => [rel, held.map(([field]) => field)]));

		const identifierFields = propertiesByRel.get(LinkRelations.IDENTIFIER.rel) ?? [];
		if (identifierFields.length === 0) throw new Error(`persisted domain "${label}" (${domainKey}) doesn't have a property with rel "${LinkRelations.IDENTIFIER.rel}"`);

		const shape = unwrapToShape(domain.schema);
		if (!shape) throw new Error(`persisted domain "${label}" (${domainKey}) has a schema that isn't an object: a persisted type's value is an object of its fields`);
		assertFieldsNamed(label, domainKey, topology, Object.keys(shape));
		assertTagUnclaimed(label, domainKey, topology);
		assertGeneratedField(domainKey, topology, propertiesByRel.get(LinkRelations.GENERATED_AT_TIME.rel) ?? [], shape);

		const engineFields = engineFieldsOf(topology) ?? {};
		const properties: Record<string, TPropertyConcern> = {};
		for (const [field, propDef] of Object.entries(topology.properties)) {
			const rel = relOf(propDef);
			if (!REL_CONTEXT[rel]) throw new Error(`persisted domain "${label}" property "${field}" has unknown rel "${rel}"`);
			const mediaType = mediaTypeOfDef(propDef);
			const [content] = contentFieldsOf({ [field]: propDef });
			properties[field] = {
				term: fieldTermOf(topology, field),
				rel,
				...(mediaType === undefined ? {} : { mediaType }),
				...(content?.kind === undefined ? {} : { kind: content.kind }),
				...(field in engineFields ? { instanceStates: true } : {}),
				...makerOf(propDef),
			};
		}

		const edges: Record<string, TEdgeConcern> = {};
		for (const [edgeField, edgeDef] of Object.entries(topologyEdges(topology))) {
			const rel = declaredEdgeRel(label, edgeField, edgeDef);
			if (!REL_CONTEXT[rel]) throw new Error(`persisted domain "${label}" edge "${edgeField}" has unknown rel "${rel}"`);
			edges[edgeField] = {
				term: fieldTermOf(topology, edgeField),
				rel,
				targets: edgeRanges(edgeDef),
				open: edgeReach(edgeRanges(edgeDef), []).open,
				...(edgeDef.rolePriority !== undefined ? { rolePriority: edgeDef.rolePriority } : {}),
				...(edgeDef.label !== undefined ? { label: edgeDef.label } : {}),
				...(edgeDef.roleNoun !== undefined ? { roleNoun: edgeDef.roleNoun } : {}),
				...(edgeDef.owns === undefined ? {} : { owns: edgeDef.owns }),
				...(edgeDef.reference === undefined ? {} : { reference: edgeDef.reference }),
				...(edgeDef.functional === undefined ? {} : { functional: edgeDef.functional }),
				...(edgeField in engineFields || instanceStates(edgeDef, rel) ? { instanceStates: true } : {}),
				...makerOf(edgeDef),
			};
		}

		assertBoundPrefixes(label, domainKey, topology);
		assertTermsDistinct(label, domainKey, topology);
		const classes = classFieldOf(topology);

		if (topology.instrumentation === true && topology.configuration === true) throw new Error(instrumentationAndConfigurationRefusal(label, domainKey));

		if (topology.displayLabel !== undefined && properties[topology.displayLabel] === undefined && edges[topology.displayLabel] === undefined)
			throw new Error(displayLabelUnknownRefusal(label, domainKey, topology.displayLabel));
		const holder = topology.holding?.by;
		if (holder !== undefined && holder !== topology.id && edges[holder] === undefined) throw new Error(holderUnknownRefusal(label, domainKey, holder));

		// The domain's own description, carried onto its served schema: a type describes itself ONCE, and every surface:
		// the type's view, a product's `_description`, a step's tool schema, reads that one text. A `.describe()` on the
		// schema would be a second description of the same type, free to drift from the one a reader is shown. Spread, never
		// mutated: jsonSchemaFor memoizes by schema identity, and schemas are shared.
		const jsonSchema = { ...jsonSchemaFor(`type ${label}`, domain.schema, "output"), description: domain.description };

		persisted[label] = HypermediaConcernSchema.parse({
			domainKey,
			label,
			idField: topology.id,
			...(idNamesNode(topology) ? { idNamesNode: true } : {}),
			identity: topology.identity,
			...(topology.type ? { asType: topology.type } : {}),
			subClassOf: topology.subClassOf === undefined ? [] : [topology.subClassOf].flat(),
			...(classes === undefined ? {} : { classes }),
			jsonSchema,
			properties,
			edges,
			...displayLabelOf(topology),
			...(topology.nameFrom === undefined ? {} : { nameFrom: topology.nameFrom }),
			enums: enumValuesOf(domain.schema),
			queryable: queryableFields({ schema: domain.schema, topology }),
			sortable: sortableFields({ schema: domain.schema, topology }),
			defaultOrder: { field: sortFieldOf(topology), order: DEFAULT_SORT_ORDER },
			accessLevels: [...levelsOf(topology)],
			validTimeField: validTimeFieldOf(topology),
			declared: !!domain.ui?.declared,
			instrumentation: topology.instrumentation === true,
			configuration: topology.configuration === true,
			keepsRevisions: topology.keepsRevisions === true,
			forksWhenSent: topology.forksWhenSent === true,
			...(topology.holding === undefined ? {} : { holding: topology.holding.category }),
			...(domain.ui ? { ui: domain.ui } : {}),
			links: topology.links === undefined ? {} : topology.links,
			description: domain.description,
			...(topology.index === undefined ? {} : { index: IndexViewSchema.parse(topology.index) }),
			incomingTallies: topology.incomingTallies === undefined ? [] : topology.incomingTallies,
		});
		assertIndexView(persisted[label]);
		assertColumnsFree(label, persisted[label].queryable);
	}
	for (const concern of Object.values(persisted)) {
		assertTallies(concern, persisted);
		assertLinkedFrom(concern, persisted);
		assertInputTypes(concern, persisted);
	}
	statedLandings(persisted);

	// Reference domains: non-persisted composites whose `topology.ranges.id`
	// points at a persisted domain. The client looks them up by domain key when
	// rendering a step input so it can present an "existing individual" picker
	// instead of requiring the composite to be constructed from scratch.
	const references: Record<string, TReferenceConcern> = {};
	for (const [domainKey, domain] of Object.entries(domains)) {
		const targetDomain = refTargetOf(domain, domains);
		const target = targetDomain === undefined ? undefined : domains[targetDomain];
		if (targetDomain === undefined || !isPersisted(target?.topology)) continue;
		references[domainKey] = { refDomain: domainKey, targetDomain, targetPersistedAs: target.topology.persistedAs };
	}

	return { persisted, references, targets: targetsByConcern(declaredTargets) };
}

/** The refusal of a page target that two declarations state, which names the target's concern. */
export const pageTargetDeclaredTwiceRefusal = (concern: string): string =>
	`the page target ${concern} is declared twice. Declare each page target once, in the module of the page that has it`;

/** Returns each declared page target by its concern, without its origin. Refuses a concern that two declarations state. */
function targetsByConcern(declared: readonly TConcernTargetDeclaration[]): TConcernCatalog["targets"] {
	const targets: TConcernCatalog["targets"] = {};
	for (const { origin: _, ...target } of declared) {
		if (targets[target.concern] !== undefined) throw new Error(pageTargetDeclaredTwiceRefusal(target.concern));
		targets[target.concern] = target;
	}
	return targets;
}

// ============================================================================
// Inverse of the @context emission: a JSON-LD @context → a persisted domain's
// topology + Zod schema, so a type can be declared in a feature (`declare type`)
// instead of a bespoke stepper. A type IS a domain with a hypermedia topology.
// ============================================================================

const IRI_TO_REL: Record<string, TRel> = Object.fromEntries(Object.entries(REL_CONTEXT).map(([rel, iri]) => [iri, rel as TRel]));

/** Type hint (xsd / primitive) → {zod, sql}. Defaults to string/TEXT. A bundler keeps an object with computed keys, so it is
 *  built by a pure call, which a bundle that doesn't read it leaves out. */
const TYPE_KINDS: Record<string, { zod: () => z.ZodType; sql: string }> = /* @__PURE__ */ (() => ({
	[XSD_INTEGER]: { zod: () => z.number(), sql: "BIGINT" },
	[XSD_DECIMAL]: { zod: () => z.number(), sql: "DOUBLE PRECISION" },
	[XSD_DOUBLE]: { zod: () => z.number(), sql: "DOUBLE PRECISION" },
	[XSD_BOOLEAN]: { zod: () => z.boolean(), sql: "BOOLEAN" },
	[XSD_DATE]: { zod: () => z.string(), sql: "TIMESTAMP" },
	[XSD_DATE_TIME]: { zod: () => z.string(), sql: "TIMESTAMP" },
}))();
/** The refusal for an XSD `@type` that TYPE_KINDS doesn't store, naming the types it does store. */
export const unsupportedXsdTypeRefusal = (typeHint: string): string =>
	`@type ${typeHint} isn't one of the supported XSD types (${Object.keys(TYPE_KINDS).join(", ")}). Use one of them, or leave @type out`;
/** The refusal for a declaration whose @context states no @id field for its type. */
export const declarationNeedsIdRefusal = (domainName: string): string => `declare type ${domainName}: declaration needs an @id field: a type is invalid without an identifier`;
/** The refusal for an @queryable field that the declaration's @context doesn't declare. */
export const queryableUndeclaredRefusal = (domainName: string, field: string): string =>
	`declare type ${domainName}: @queryable lists ${field}, which the @context doesn't declare. Declare it, or remove it from @queryable`;
/** The kind of a field a declaration states by its XSD `@type`: a string where it leaves `@type` out. Throws for a type TYPE_KINDS doesn't
 *  store, which a misspelled `@type` would otherwise store as text. */
const kindOf = (typeHint?: string) => {
	if (typeHint === undefined) return STRING_KIND;
	const kind = TYPE_KINDS[typeHint];
	if (kind === undefined) throw new Error(unsupportedXsdTypeRefusal(typeHint));
	return kind;
};
/** The `@type` of a field whose values are addresses, as JSON-LD states it. */
export const ADDRESS_TYPE = "@id";
/** The kind of a field a declaration doesn't type. */
const STRING_KIND = { zod: () => z.string(), sql: "TEXT" };

/**
 * Build a persisted domain's topology + schema from a JSON-LD `@context` (inverse of the emission above).
 * The field mapped to `@id` is the identifier (required: a persisted type is invalid without one);
 * entries with a `range` are edges; a party that one names is stated by a source; one typed `@id` holds an address outside the store; others are properties whose rel comes from the IRI (canonical
 * REL_CONTEXT vocabulary). `published` (structural timeline field) is auto-injected if absent;
 * `@queryable` fields become typed sortColumns. `@disjointWith` names the declared types that don't share a record with it.
 */
export function hypermediaDomainFromContext(domainName: string, doc: THypermediaContext): { topology: THypermediaTopology; schema: z.ZodType } {
	const ctx = doc["@context"];
	const properties: Record<string, TPropertyDef> = {};
	const edges: TDeclaredEdges = {};
	const fields: Record<string, z.ZodType> = {};
	const sqlKinds: Record<string, string> = {};
	let idField: string | undefined;
	for (const [field, entry] of Object.entries(ctx)) {
		const obj = typeof entry === "string" ? { "@id": entry } : entry;
		if (obj["@id"] === "@id") {
			idField = field;
			properties[field] = LinkRelations.IDENTIFIER.rel;
			fields[field] = z.string().min(1);
			continue;
		}
		const rel = IRI_TO_REL[obj["@id"]];
		if (!rel) throw new Error(`declare type ${domainName}: unknown rel IRI "${obj["@id"]}" for "${field}" (not in the link-relation vocabulary)`);
		if (obj.range) {
			edges[field] = { range: obj.range, ...sourcedRel(rel) };
			continue;
		}
		// JSON-LD states a field whose values are addresses by the type "@id".
		const isAddress = obj["@type"] === ADDRESS_TYPE;
		const kind = isAddress ? STRING_KIND : kindOf(obj["@type"]);
		properties[field] = isAddress ? { ...sourcedRel(rel), holds: PROPERTY_HOLDS.address } : namesParty(rel) ? { rel, maker: MAKER.source } : rel;
		fields[field] = kind.zod();
		sqlKinds[field] = kind.sql;
	}
	if (!idField) throw new Error(declarationNeedsIdRefusal(domainName));
	if (!Object.values(properties).includes(LinkRelations.GENERATED_AT_TIME.rel)) {
		properties.generatedAtTime = LinkRelations.GENERATED_AT_TIME.rel;
		// A real ISO timestamp, not "": the quad/timeline path parses this field and rejects empty.
		fields.generatedAtTime = GeneratedAtTimeTextSchema;
		sqlKinds.generatedAtTime = "TIMESTAMP";
	}
	const queryable = doc["@queryable"] ?? [];
	const sortColumns = Object.fromEntries(
		queryable.map((f) => {
			const kind = sqlKinds[f];
			if (kind === undefined) throw new Error(queryableUndeclaredRefusal(domainName, f));
			return [f, kind];
		}),
	);
	const topology: THypermediaTopology = {
		persistedAs: domainName,
		identity: namedByItself(idField),
		id: idField,
		accessLevel: doc["@accessLevel"],
		properties,
		...(Object.keys(edges).length ? { edges } : {}),
		...(queryable.length ? { sortColumns } : {}),
		...(doc["@disjointWith"] === undefined ? {} : { disjointWith: doc["@disjointWith"] }),
	};
	// A step-declared type is persisted like any stepper-declared one, so its records state the level every persisted
	// type carries, and registration adds the property that states it.
	return { topology, schema: PersistedVertexSchema.extend(fields).strict() };
}

/** Returns `fields`, which `type` declares in `topology.countedBy`. Throws where the type isn't instrumentation, since a
 *  store removes only instrumentation records past its retention, or where a field isn't one a read compares, since a
 *  density reads the counts by its group and filter fields. */
function countedFields(type: string, schema: z.ZodType | undefined, topology: THypermediaTopology, fields: readonly string[]): readonly string[] {
	if (!topology.instrumentation)
		throw new Error(
			`${type} declares countedBy, which applies only to an instrumentation type: a store keeps counts of the instrumentation records it removes. Declare instrumentation or remove countedBy`,
		);
	const queryable = queryableFields({ schema, topology });
	const uncompared = fields.filter((field) => !queryable.includes(field));
	if (uncompared.length > 0)
		throw new Error(`${type} lists ${uncompared.join(", ")} in countedBy, and only queryable fields can be counted by. Its queryable fields are ${queryable.join(", ")}`);
	return fields;
}

const NO_EDGES: ReadonlySet<string> = new Set();

/** Build ResourceRels from world.domains concern metadata. */
export function buildResourceRels(domains: Record<string, TRegisteredDomain>): ResourceRels {
	const types: string[] = [];
	const idFields = new Map<string, string>();
	const relMaps = new Map<string, Record<string, string>>();
	const schemas = new Map<string, z.ZodType>();
	const titledBy = new Map<string, TTitledBy>();
	const ownedEdges = new Map<string, ReadonlySet<string>>();
	const instrumentation = new Set<string>();
	const countedBy = new Map<string, readonly string[]>();
	const retentions = new Map<string, Readonly<Record<string, number>> | undefined>();
	const uniqueFields = new Map<string, readonly (readonly string[])[]>();
	const endings = new Map<string, TEnding>();
	const fieldByRel = (type: string, rel: string): string | undefined => {
		const rels = relMaps.get(type);
		if (!rels) return undefined;
		for (const [field, r] of Object.entries(rels)) {
			if (r === rel) return field;
		}
		return undefined;
	};

	for (const domain of Object.values(domains)) {
		if (!isPersisted(domain.topology)) continue;
		const topology = domain.topology;
		const type = topology.persistedAs;
		types.push(type);
		idFields.set(type, topology.id);
		schemas.set(type, domain.schema);
		const title = titledByOf(topology);
		if (title) titledBy.set(type, title);
		ownedEdges.set(type, ownedEdgesOf(topologyEdges(topology)));
		if (topology.instrumentation) instrumentation.add(type);
		const counted = topology.countedBy === undefined ? [] : countedFields(type, domain.schema, topology, topology.countedBy);
		countedBy.set(type, counted);
		uniqueFields.set(type, uniqueFieldsOf(type, topology));
		const rels: Record<string, string> = {};
		for (const [field, def] of Object.entries(topology.properties)) {
			rels[field] = relOf(def);
		}
		// Universal rdfs:label: every persisted type may carry a `label` that titles it (the explicit, type-agnostic
		// display label: the affordance for naming a name-less instance, e.g. a Principal/DID). Injected only when the
		// type doesn't declare a `label` field and doesn't already map another field to rdfs:label; inert until a vertex sets it.
		if (rels.label === undefined && !Object.values(rels).includes(LinkRelations.LABEL.rel)) rels.label = LinkRelations.LABEL.rel;
		relMaps.set(type, rels);
		const status = fieldByRel(type, LinkRelations.ACTION_STATUS.rel);
		if (topology.instrumentation && status !== undefined && !counted.includes(status)) throw new Error(statusUncountedRefusal(type, status));
		const ending = endingOf(type, topology, (rel) => fieldByRel(type, rel));
		if (ending !== undefined) endings.set(type, ending);
		if (topology.retention === undefined) retentions.set(type, undefined);
		else {
			if (status === undefined) throw new Error(retentionUnmappedRefusal(type, LinkRelations.ACTION_STATUS.rel));
			if (fieldByRel(type, LinkRelations.ENDED_AT_TIME.rel) === undefined) throw new Error(retentionUnmappedRefusal(type, LinkRelations.ENDED_AT_TIME.rel));
			retentions.set(type, retentionOf(type, domain.schema, status, topology.retention));
		}
	}

	return {
		types,
		field: fieldByRel,
		idField: (type) => {
			const id = idFields.get(type);
			if (!id) throw new Error(undeclaredIdFieldRefusal(type));
			return id;
		},
		createdField: (type) => {
			const f = fieldByRel(type, LinkRelations.GENERATED_AT_TIME.rel);
			if (!f) throw new Error(`Persisted type "${type}" doesn't have a property mapped to ${LinkRelations.GENERATED_AT_TIME.rel}`);
			return f;
		},
		nameField: (type) => fieldByRel(type, LinkRelations.NAME.rel),
		contentField: (type) => fieldByRel(type, LinkRelations.CONTENT.rel),
		titledBy: (type) => titledBy.get(type),
		ownedEdges: (type) => ownedEdges.get(type) ?? NO_EDGES,
		instrumentation: (type) => instrumentation.has(type),
		countedBy: (type) => {
			const fields = countedBy.get(type);
			if (fields === undefined) throw new Error(undeclaredResourceTypeRefusal(type, "isn't counted by a field"));
			return fields;
		},
		retention: (type) => {
			if (!retentions.has(type)) throw new Error(undeclaredResourceTypeRefusal(type, "doesn't declare retention"));
			return retentions.get(type);
		},
		uniqueFields: (type) => {
			const sets = uniqueFields.get(type);
			if (sets === undefined) throw new Error(undeclaredResourceTypeRefusal(type, "doesn't declare unique fields"));
			return sets;
		},
		ending: (type) => endings.get(type),
		fields: (type) => {
			const rels = relMaps.get(type);
			if (rels === undefined) throw new Error(undeclaredResourceTypeRefusal(type, "doesn't declare fields"));
			return rels;
		},
		schema: (type) => {
			const s = schemas.get(type);
			if (!s) throw new Error(`Unknown resource type: ${type}`);
			return s;
		},
	};
}

/**
 * The single rule for a node's display label, used by every cluster producer (quad
 * stores and the live-snapshot merge) so a node's title can never differ between
 * views. Priority: the reader's explicit rdfs:label → the type's own declared labeling
 * property (`topology.displayLabel`) → the shared headline (NAME/CONTENT) → the shortest
 * linked-body preview → a weak provenance pointer (seqPath/schemaObject/context) → the
 * subject id. The body outranks the weak pointers so a body-backed node (e.g. a Note
 * carrying a seqPath) is titled by its body, not "seqPath: …". Always returns a non-empty,
 * length-bounded string.
 *
 * `displayLabel` is the type's declaration resolved for THIS node: `linkedLabel` for an
 * iri-ranged rel (the label of the individual it points at, which the caller reads: a
 * proxy is titled by what it stands for), otherwise the rel's own value off this node.
 * A type that doesn't declare one is unaffected; this code doesn't name a type.
 */
export function composeDisplayLabel(args: TTitleSource): string {
	const { title, markdown } = titleRead(args);
	// A markdown title reads in a label as its words. One that writes no words, such as an image without alternative text, leaves the
	// record titled by its id. Truncation follows, so it never cuts markup.
	return ellipsize(markdown ? plainText(title) || args.id.trim() : title, MAX_DISPLAY_LABEL_LEN);
}

/** The inputs that title one record. `rels` maps each field of the record's type to its rel. `getProperty` reads one of
 *  the record's values. `bodyContents` holds the text of the record's linked bodies. `displayLabel` holds the type's
 *  declared title for the record. `id` holds the record's id. */
export type TTitleSource = {
	rels: Record<string, string> | undefined;
	getProperty: (field: string) => unknown;
	bodyContents?: ReadonlyArray<string | null | undefined>;
	displayLabel?: TDeclaredTitle;
	id: string;
};

/** Returns the text that titles a record by the priority that `composeDisplayLabel` states, as its source writes it, so a surface
 *  that renders markdown renders it. The text doesn't start or end with whitespace. `composeTitle` doesn't bound the text to
 *  `MAX_DISPLAY_LABEL_LEN`, so a caller bounds it to its own length. */
export const composeTitle = (args: TTitleSource): string => titleRead(args).title;

/** A record's title as its source writes it, and whether that text is markdown: a field its type declares markdown is, as is a
 *  content field or a linked body unless the record states another media type. A name a type doesn't declare markdown, such as a
 *  file's name, is its characters. */
function titleRead(args: TTitleSource): { title: string; markdown: boolean } {
	const explicit = resolveFromCandidates(args.rels, args.getProperty, DISPLAY_LABEL_EXPLICIT);
	const declared = explicit ? undefined : resolveDeclaredLabel(args);
	const shared =
		explicit || declared
			? undefined
			: DISPLAY_LABEL_SHARED.map((candidate) => ({ rel: candidate.rel, text: resolveFromCandidates(args.rels, args.getProperty, [candidate]) })).find(
					({ text }) => text !== undefined,
				);
	const stated = explicit ?? declared ?? shared?.text;
	// A record whose media type is JSON holds a document, which titles it by its name, type and id, never by its text.
	const json = stated !== undefined && holdsJsonDocument(args.rels, args.getProperty);
	const headline = json ? jsonDocumentTitle(stated) : stated;
	const body = headline ? undefined : shortestBody(args.bodyContents ?? []);
	const written = (headline ?? body)?.trim();
	if (!written) return { title: (resolveFromCandidates(args.rels, args.getProperty, DISPLAY_LABEL_WEAK) ?? args.id).trim(), markdown: false };
	const media = statedMediaOf(args.rels, args.getProperty);
	const content = body !== undefined || shared?.rel === LinkRelations.CONTENT.rel;
	const markdown =
		!json && ((declared !== undefined && args.displayLabel?.mediaType === MEDIA_TYPE.markdown) || (content && (media ?? MEDIA_TYPE.markdown) === MEDIA_TYPE.markdown));
	return { title: written, markdown };
}

type LabelQuad = { predicate: string; object: unknown; objectType?: string };

/**
 * The edges of a type that own their target (`owns: true`), by edge name.
 * X-DECISION: an owned part is what its owner owns through an edge declared `owns`, not a type with a particular name, whatever the
 * edge is named. A part has no search rows of its own, a search reads its text as its owner's and returns the owner, it is read with
 * its owner, and a listing shows no content for it.
 */
export const ownedEdgesOf = (edges: Readonly<Record<string, { owns?: boolean }>>): ReadonlySet<string> =>
	new Set(Object.entries(edges).flatMap(([edge, { owns }]) => (owns ? [edge] : [])));

/**
 * Whether a type with the relations `rels` is a representation: it declares a `content` and a media type and no name of its own.
 * X-DECISION: the text of an owned part that is a representation is its owner's, searched and read with the owner. An owned type with
 * a name of its own keeps its own search rows.
 */
export const isRepresentation = (rels: Readonly<Record<string, string>>): boolean => {
	const held = new Set(Object.values(rels));
	return held.has(LinkRelations.CONTENT.rel) && held.has(LinkRelations.MEDIA_TYPE.rel) && !held.has(LinkRelations.NAME.rel);
};

/** The types that some edge owns: the ranges of the edges declared `owns`, which a store holds as parts of their owners. */
export const ownedParts = (edges: Iterable<{ owns?: boolean; ranges: readonly string[] }>): ReadonlySet<string> =>
	new Set([...edges].flatMap(({ owns, ranges }) => (owns ? ranges : [])));

/**
 * Display label for a subject from quads alone: the one quad-based label builder shared by every
 * quad-holding producer (the in-memory store and the live-snapshot merge), so they can't drift.
 * `bodyContentOf` resolves a linked Body subject to its content; `rels` is the field→rel map (absent
 * where a concern catalog isn't loaded, then only the body preview and id apply).
 */
export function displayLabelForQuads(
	type: string,
	subject: string,
	subjectQuads: ReadonlyArray<LabelQuad>,
	ownedEdges: ReadonlySet<string>,
	bodyContentOf: (bodySubject: string) => string | undefined,
	rels: Record<string, string> | undefined,
	declared?: TDeclaredTitle,
): string {
	const bodyContents = linkedBodyContents(subjectQuads, ownedEdges, bodyContentOf);
	// A list arrives as one quad holding it or as a quad for each member.
	const getProperty = (field: string) => {
		const values = subjectQuads
			.filter((q) => q.predicate === field && q.objectType === undefined && (typeof q.object === "string" || typeof q.object === "number" || Array.isArray(q.object)))
			.map((q) => q.object);
		return values.length > 1 ? values : values[0];
	};
	return composeDisplayLabel({ rels, getProperty, bodyContents, id: subject, ...(declared ? { displayLabel: declared } : {}) });
}

/** Parse a value as epoch ms (ISO date string or number). */
export function parseTimestampValue(val: unknown): number | null {
	if (typeof val === "number") return val;
	if (typeof val === "string") {
		const d = new Date(val);
		if (!Number.isNaN(d.getTime())) return d.getTime();
	}
	return null;
}

// ============================================================================
// JSON-LD context, derived from domain topology
// ============================================================================

/**
 * Map a rel's RDF range to its UI rendering category.
 *   iri       → "item"    (navigable link to another individual)
 *   address   → "item"    (navigable link to an address that isn't a record's)
 *   container → "select"  (multi-valued structure; select-like control)
 *   literal   → "filter"  (scalar value; filter/text control)
 *
 * Unknown rels default to "filter": the safest neutral rendering.
 */
function linkRelFromSemantic(rel: string): "item" | "filter" | "select" {
	const range = getRelRange(rel);
	if (range === REL_RANGE.iri || range === REL_RANGE.address) return "item";
	if (range === "container") return "select";
	return "filter";
}

/** A JSON-LD context document: its term map, and the class and property nodes it states. */
export type TJsonLdContextDocument = { "@context": Record<string, unknown>; "@graph": Record<string, unknown>[] };

/** Build JSON-LD context from domain topology. Derives URI mappings from domain property rels. A context that states records
 *  binds the records' prefix to their namespace, so a record's `@id` expands through it; haibun's own prefix keeps the
 *  namespace of the serving host. */
export function getJsonLdContext(domains: Record<string, TRegisteredDomain>, haibunNs: string, records?: TRecordNamespace): TJsonLdContextDocument {
	const context: Record<string, unknown> = { "@version": 1.1, ...STANDARD_NAMESPACES, hbn: haibunNs };
	if (records !== undefined) context[records.prefix] = records.namespace;
	// JSON-LD 1.1 type-scoped context. Each @type carries a nested @context mapping ITS field/edge terms to the genuine
	// IRIs its own rels declare, so a field name reused across domains (e.g. "expires", "author", "type") resolves to the
	// CORRECT IRI under each type, honoring the per-domain rel (which also drives column-view presentation: filter via
	// CONTEXT, id via IDENTIFIER, item/select via linkRelFromSemantic) without a flat global collision.
	//
	// A term is ALSO emitted at the top level as a fallback for a type-less reference, but ONLY when every domain that
	// declares it states the same @id. A term that maps to differing IRIs across domains (e.g. `author` → schema:author
	// in one type but as:tag in another) is left OUT of the top level: a last-wins emission there would be
	// non-deterministic (registration order determines the winner) and could give a type-less reference the wrong IRI. Such
	// a term is still resolved correctly under each type's scoped @context, which is what a 1.1 processor applies.
	// The @context holds ONLY JSON-LD term definitions (a term → its IRI, `@type: @id` for links, a type-scoped @context).
	// The ontology it describes: the rdfs:subClassOf / rdfs:subPropertyOf axioms and haibun's own `hbn:rel` presentation
	// hint: are NOT term-definition keywords, so they are emitted as real RDF nodes in a sibling `@graph`, keeping the
	// context a valid JSON-LD 1.1 context while the same document still carries the vocabulary's ontology.
	const topTerm = new Map<string, { node: Record<string, unknown>; consistent: boolean }>();
	const offerTopTerm = (key: string, node: Record<string, unknown>): void => {
		const prior = topTerm.get(key);
		if (!prior) topTerm.set(key, { node, consistent: true });
		else if (JSON.stringify(prior.node) !== JSON.stringify(node)) prior.consistent = false;
	};
	const iriRef = (x: string | string[]): unknown => (Array.isArray(x) ? x.map((v) => ({ "@id": v })) : { "@id": x });
	// One RDF Property node per vocabulary IRI: its rel-derived presentation hint (hbn:rel) and its rdfs:subPropertyOf axiom.
	const propNodes = new Map<string, Record<string, unknown>>();
	const declareProp = (iri: string, hbnRel: string, subProperty: string | string[] | undefined): void => {
		if (propNodes.has(iri)) return;
		const node: Record<string, unknown> = { "@id": iri, "@type": RDF_PROPERTY, [hbnTerm("rel")]: hbnRel };
		if (subProperty !== undefined) node[LinkRelations.SUB_PROPERTY_OF.uri] = iriRef(subProperty);
		propNodes.set(iri, node);
	};
	const subPropertyAxiom = (rel: string | undefined): string | string[] | undefined => {
		const sp = rel ? subPropertyOfRel(rel) : undefined;
		if (sp === undefined) return undefined;
		const parentIri = (parent: string): string => {
			// `parent` is a name a declaration states, which REL_CONTEXT may not hold.
			const iri = (REL_CONTEXT as Readonly<Record<string, string | undefined>>)[parent];
			if (iri === undefined) throw new Error(`LinkRelations ${String(rel)} states subPropertyOf ${parent}, which isn't a LinkRelations rel; declare ${parent} in LinkRelations`);
			return iri;
		};
		return Array.isArray(sp) ? sp.map(parentIri) : parentIri(sp);
	};
	// A field's own term is a subproperty of its rel's term, which states the rel's own axiom; a field that carries its rel's
	// term states that axiom itself. A declared parent stands in place of the rel.
	const declareField = (uri: string, hbnRel: string, rel: TRel | undefined, declared: string | string[] | undefined): void => {
		const relIri = rel === undefined ? undefined : REL_CONTEXT[rel];
		if (relIri === undefined || relIri === uri) return declareProp(uri, hbnRel, declared === undefined ? subPropertyAxiom(rel) : declared);
		declareProp(uri, hbnRel, declared === undefined ? relIri : declared);
		declareProp(relIri, hbnRel, subPropertyAxiom(rel));
	};
	const classNodes: Array<Record<string, unknown>> = [];
	for (const domain of Object.values(domains)) {
		if (!isPersisted(domain.topology)) continue;
		const topology = domain.topology;
		// A type's own vocabulary prefixes (CURIEs its @types/rels use beyond the standards + haibun's own), merged into the
		// served context. Registration refuses a prefix that already stands for another namespace (`assertNamesFree`).
		for (const [prefix, iri] of topology.namespaces === undefined ? [] : Object.entries(topology.namespaces)) context[prefix] = iri;
		const scoped: Record<string, unknown> = {};
		const fieldSchemas = jsonSchemaFor(`type ${topology.persistedAs}`, domain.schema, "output").properties as Record<string, unknown> | undefined;
		const put = (key: string, node: Record<string, unknown>): void => {
			scoped[key] = node;
			offerTopTerm(key, node);
		};
		for (const [prop, def] of Object.entries(topology.properties)) {
			const rel = relOf(def);
			// A field carries the standard term it declares, or else its own term, a subproperty of its rel, so two fields that
			// share a rel stay apart.
			const uri = fieldTermOf(topology, prop);
			// A record's document states each of its classes by its IRI (`classIriOf`), and `rdf:type` is RDF's own property, which no type declares.
			if (uri === RDF_TYPE_TERM) {
				put(prop, { "@id": uri, "@type": "@id" });
				continue;
			}
			const linkRel = linkRelFromSemantic(rel);
			// A path the instance serves expands under the origin of the records, so a context without their namespace leaves it a path.
			const vocab = valueVocabOf(def, records);
			const node: Record<string, unknown> = { "@id": uri };
			const datatype = datatypeOfField(fieldSchemas?.[prop]);
			if (datatype === JSON_LD_JSON) {
				node["@type"] = datatype;
			} else if (vocab !== undefined) {
				node["@type"] = "@vocab";
				node["@context"] = { "@vocab": vocab };
			} else if (linkRel === "item") {
				node["@type"] = "@id";
			} else if (datatype !== undefined) {
				node["@type"] = datatype;
			}
			put(prop, node);
			declareField(uri, linkRel, rel, undefined);
		}
		for (const [edge, edgeDef] of Object.entries(topologyEdges(topology))) {
			const rel = edgeRelOf(edge, edgeDef);
			const uri = fieldTermOf(topology, edge);
			put(edge, { "@id": uri, "@type": "@id" });
			// The edge's subPropertyOf: the topology may declare it per-edge (the discourse rels do, subPropertyOf inReplyTo),
			// else an edge's own term is a subproperty of its rel, and a rel's own term states the rel's axiom in LinkRelations.
			declareField(uri, "item", rel, (edgeDef as { subPropertyOf?: string | string[] }).subPropertyOf);
		}
		// The bare type label maps to its class PLUS the type-scoped @context above (so `@type: "Person"` resolves to
		// `hbn:Person` and activates Person's term scope). A type conforming to published standard context(s) references
		// them as a JSON-LD 1.1 array with the standard URLs LAST, so the official term mappings stay authoritative (a later
		// context wins): this type's own ADDITIONAL field terms come first and survive only where the standard doesn't define the term,
		// never overriding a term the standard's own context defines. Absent, the scoped object stands alone.
		const typeContext = topology.standardContexts?.length ? [scoped, ...topology.standardContexts] : scoped;
		// The bare type label names the type's own class in haibun's namespace. Several types declare one @type IRI, such as
		// prov:Entity, so the declared IRI is a superclass of each, beside the classes it declares in `subClassOf`. A class
		// node keeps its own axioms, and a record of the type is a member of each superclass of its class.
		const classIri = `hbn:${topology.persistedAs}`;
		context[topology.persistedAs] = { "@id": classIri, "@context": typeContext };
		const superclasses = [...(topology.type === undefined ? [] : [topology.type]), ...(topology.subClassOf === undefined ? [] : [topology.subClassOf].flat())];
		const classNode: Record<string, unknown> = { "@id": classIri, "@type": RDFS_CLASS };
		if (superclasses.length > 0) classNode[LinkRelations.SUB_CLASS_OF.uri] = iriRef(superclasses);
		classNodes.push(classNode);
	}
	// A field named as a type or as another type's prefix is a term of its own type's scope alone.
	for (const [key, { node, consistent }] of topTerm) if (consistent) context[key] ??= node;
	// A record states a vocabulary edge, such as its provenance, whether or not its type declares the edge, so each such rel is a term where
	// no type's scope or top-level term defines the key. A processor then expands the edge the record states instead of dropping it.
	for (const [rel, iri] of Object.entries(REL_CONTEXT)) if (isVocabularyEdge(rel) && !topTerm.has(rel)) context[rel] ??= { "@id": iri, "@type": "@id" };
	return { "@context": context, "@graph": [...classNodes, ...propNodes.values()] };
}
