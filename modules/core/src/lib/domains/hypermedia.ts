/**
 * Hypermedia concern catalog, canonical contract between server and SPA.
 *
 * Grounded in ActivityStreams / JSON-LD.  Derived entirely from getConcerns domains
 * with TDomainTopology: one declaration drives CRUD, JSON-LD context, and UI behaviour.
 *
 * StepDiscovery (the show steps step) embeds a ConcernCatalog so any client (shu, MCP, ...)
 * receives machine-readable hypermedia metadata without a separate RPC call.
 */

import * as z from "zod";
import {
	edgeRanges,
	REL_CONTEXT,
	LinkRelations,
	BODY_LABEL,
	getRelRange,
	propertyIriOf,
	propertyVocabOf,
	isPersisted,
	sortFieldOf,
	type TPropertyDef,
	type TRel,
	type THypermediaTopology,
	PersistedVertexSchema,
	edgeRelOf,
	declaredEdgeRel,
} from "./resources.js";
import { ACTUALITY_FIELD } from "../actuality/domains/seq-path.js";
import type { TSearchCondition } from "../steps/domains/quad-types.js";
import { describedWithContract, type TContractSentences } from "../steps/domains/contract.js";
import { textDigestOf } from "./body-digest.js";

/** Resolve a property def to its rel, regardless of plain-string or object (content / term) form. */
export function relOf(def: TPropertyDef): TRel {
	return typeof def === "string" ? def : (def.rel as TRel);
}

/** Returns the field that states when each record of a type ended: the property its topology maps to prov:endedAtTime, else
 *  the time each record was generated. A type that doesn't declare an end holds entities, and an entity ends at its generation. */
export function endFieldOf(topology: THypermediaTopology): string {
	const ended = Object.entries(topology.properties).find(([, def]) => relOf(def) === LinkRelations.ENDED_AT_TIME.rel);
	return ended === undefined ? LinkRelations.GENERATED_AT_TIME.rel : ended[0];
}

/** Schema field kinds that are queryable by their nature, bounded values a store can index and compare.
 *  A string is queryable only as a CONTEXT facet, never from its type. */
/** The kind of a field its schema types as a date. */
const DATE_KIND = "date";
const BOUNDED_PRIMITIVE_KINDS = new Set(["number", "int", "boolean", DATE_KIND, "enum", "literal"] as const);
export type TBoundedPrimitiveKind = typeof BOUNDED_PRIMITIVE_KINDS extends Set<infer K> ? K : never;

/** THE classification of a schema field's queryable kind (wrapper-unwrapped; a safe-int number reports "int").
 *  Consumers that must match, the offered surface here and a store's column mapping, all read this one function. */
export function boundedPrimitiveKind(field: z.ZodType): TBoundedPrimitiveKind | undefined {
	const { inner } = unwrap(field);
	const def = (inner as { _zod?: { def?: { type?: string; format?: string } } })._zod?.def;
	if (def?.type === "number" && def.format === "safeint") return "int";
	return def?.type !== undefined && (BOUNDED_PRIMITIVE_KINDS as Set<string>).has(def.type) ? (def.type as TBoundedPrimitiveKind) : undefined;
}

/** A persisted type's fields as its schema declares them, and empty where it doesn't declare a schema. */
function schemaShape(schema: z.ZodType | undefined): Record<string, z.ZodType> {
	return (schema && unwrapToShape(schema)) || {};
}

/** The queryable surface of a persisted type, from its declaration alone: declared sortColumns, CONTEXT facets,
 *  the GENERATED_AT_TIME field, and bounded primitive schema fields. The identifier is excluded: an id
 *  dereferences, it is not searched. Every layer that offers or accepts field queries reads this one derivation,
 *  so what a client is offered is what a store accepts. */
export function queryableFields(domain: { schema: z.ZodType | undefined; topology: THypermediaTopology }): string[] {
	const topology = domain.topology;
	const out = new Set<string>(topology.sortColumns === undefined ? [] : Object.keys(topology.sortColumns));
	for (const [field, def] of Object.entries(topology.properties)) {
		const rel = relOf(def);
		if (rel === LinkRelations.CONTEXT.rel || rel === LinkRelations.GENERATED_AT_TIME.rel) out.add(field);
	}
	for (const [field, zodField] of Object.entries(schemaShape(domain.schema))) if (boundedPrimitiveKind(zodField) !== undefined) out.add(field);
	out.delete(topology.id);
	return [...out].sort();
}

/** The directions in which a read orders its records. */
export const SORT_ORDER = { asc: "asc", desc: "desc" } as const;
/** The direction a read of one type orders its records in where the read doesn't state one: descending, the latest first. */
export const DEFAULT_SORT_ORDER = SORT_ORDER.desc;

/** The fields a read of a persisted type may order its records by, which each store accepts and refuses another: its declared
 *  `sortColumns`, each field its schema types as a date, which places a record in time, the field it orders by where a read doesn't
 *  state one, and `generatedAtTime`, which every record states. A number or a flag that a filter compares is outside the set
 *  unless the type declares a sort column for it. */
export function sortableFields({ schema, topology }: { schema: z.ZodType | undefined; topology: THypermediaTopology }): string[] {
	const dated = Object.entries(schemaShape(schema)).flatMap(([field, zodField]) => (boundedPrimitiveKind(zodField) === DATE_KIND ? [field] : []));
	const declared = Object.keys(topology.sortColumns === undefined ? {} : topology.sortColumns);
	return [...new Set([...declared, ...dated, sortFieldOf(topology), LinkRelations.GENERATED_AT_TIME.rel])].sort();
}

/** The fields a store indexes for a persisted type: the id that names a record and its sort columns. A read that filters or orders
 *  by another field reads every record of the type. */
export const indexedFields = (topology: THypermediaTopology): string[] => [
	topology.id,
	...Object.keys(topology.sortColumns === undefined ? {} : topology.sortColumns),
	...Object.keys(topology.digests === undefined ? {} : topology.digests),
];

/** Returns filters with each filter of a digested text replaced by the filter of its digest. Throws for a comparison of a digested
 *  text other than equality, since its digest doesn't order the text. */
export function digestedFilters(topology: THypermediaTopology, filters: readonly TSearchCondition[]): TSearchCondition[] {
	return filters.map((filter) => {
		const digest = topology.digests?.[filter.predicate];
		if (digest === undefined) return filter;
		if (filter.operator !== "eq") throw new Error(`${topology.persistedAs} indexes ${filter.predicate} by its digest, so a filter compares it with is, not ${filter.operator}`);
		return { predicate: digest, operator: "eq", value: textDigestOf(String(filter.value)) };
	});
}

/**
 * Returns the persisted type a record names through a field whose declared range (`topology.ranges`) is the persisted
 * types, or undefined where the record doesn't name one. A Class record names the type it describes. Throws where a
 * record names more than one type.
 */
export function typeDescribedBy(domains: Record<string, TRegisteredDomain>, label: string, record: Record<string, unknown>): string | undefined {
	const declared = hypermediaDomainMap(domains);
	const typeFields = Object.entries(declared.get(label)?.topology.ranges ?? {}).flatMap(([field, range]) => (range === DOMAIN_PERSISTED_TYPE ? [field] : []));
	const named = typeFields.map((field) => record[field]).filter((value): value is string => typeof value === "string" && declared.has(value));
	if (named.length > 1) throw new Error(`a ${label} record names the types ${named.join(", ")}, and a record describes the records of one type`);
	return named[0];
}

/**
 * The rels naming what a record is about, who it involves and what context it states. A reader names one of those
 * when they search.
 *
 * An allowlist rather than a list of exceptions: a rel added later states a new kind of value, and a search reading
 * every rel it doesn't yet exclude would read that one. Times, a level, a place in a run and a media type each name
 * something about a record rather than its subject, and `tag` names a value that is only a value, so a search
 * reading any of them returns every record carrying the value named.
 *
 * `identifier` is absent. A type's identifier holds a handle a reader knows a record by, such as an address, and holds a
 * handle the system generated, such as a record's own sequence id. A search reading it returns, for an ordinary term,
 * every record of the type that requested it, since every record of a type carries ordinary words in its generated handle.
 * Separating the two needs a type to state which kind its identifier holds, which a topology doesn't state.
 */
const SEARCHED_RELS: ReadonlySet<string> = new Set([
	LinkRelations.NAME.rel,
	LinkRelations.CONTENT.rel,
	LinkRelations.ATTRIBUTED_TO.rel,
	LinkRelations.ADDRESSED_TO.rel,
	LinkRelations.AUDIENCE.rel,
	LinkRelations.CONTEXT.rel,
]);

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
	const searched = [...properties, ...edgeFields].filter(
		({ field, rel }) => rel !== undefined && SEARCHED_RELS.has(rel) && (shape[field] === undefined || isTextField(shape[field])),
	);
	return searched.map(({ field }) => field).sort();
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

/** How a reader reaches a property: a filter compares it, or a search reads its text. A property that isn't reached either way is
 *  held and shown, and a reader can't query it. */
export const REACHED_BY = { filter: "filter", search: "search" } as const;
type TReachedBy = (typeof REACHED_BY)[keyof typeof REACHED_BY];

/**
 * What a type offers a reader: per property, the primitive that reaches it, and per relation its records point through,
 * the type at the other end.
 *
 * A reference read names a record and returns the records pointing at it, so a reader finding the messages a party sent
 * names the party and the relation a message points through, with the message type as the label. The relations and
 * their types are what that read takes.
 */
export const QuerySurfaceSchema = z.object({
	label: z.string(),
	properties: z.record(z.string(), z.array(z.enum([REACHED_BY.filter, REACHED_BY.search]))),
	references: z.record(z.string(), z.array(z.string()).min(1)),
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

/** Which primitive reaches each property of a type, and the type at which each of its relations points. A property reached two
 *  ways states both. */
export function querySurface(domain: { schema: z.ZodType | undefined; topology: THypermediaTopology }): TQuerySurface {
	const reached: Array<[string, TReachedBy]> = [
		...queryableFields(domain).map((field): [string, TReachedBy] => [field, REACHED_BY.filter]),
		...searchableFields(domain).map((field): [string, TReachedBy] => [field, REACHED_BY.search]),
	];
	const properties = Object.fromEntries([...Map.groupBy(reached, ([field]) => field)].map(([field, held]) => [field, held.map(([, by]) => by)]));
	const references = Object.fromEntries((domain.topology.edges === undefined ? [] : Object.entries(domain.topology.edges)).map(([relation, edge]) => [relation, edgeRanges(edge)]));
	return QuerySurfaceSchema.parse({ label: domain.topology.persistedAs, properties, references });
}

/** The character every JSON-LD keyword begins with, such as `@id` and `@type` (JSON-LD 1.1 §1.7). */
export const JSON_LD_KEYWORD = "@";

/** Whether an edge is a relation of the shared vocabulary that reaches an IRI, which a record of any type may state, as a typed
 *  link in a text states it. */
export const isVocabularyEdge = (edge: string): boolean => getRelRange(edge) === "iri";

/** Returns whether a record of the type `surface` describes can hold the edge: its type declares the edge, or the shared vocabulary
 *  holds it. A read of a record's edges reads only these relations. */
export const holdsEdge = ({ references }: TQuerySurface, edge: string): boolean => edge in references || isVocabularyEdge(edge);

/** Throws where a type's surface doesn't declare the edge a write states and the shared vocabulary doesn't hold it, so a record
 *  holds only the edges its type or the vocabulary declares. */
export function assertDeclaredEdge(surface: TQuerySurface, edge: string): void {
	if (holdsEdge(surface, edge)) return;
	const { label, references } = surface;
	const declared = Object.keys(references);
	throw new Error(
		`${label} doesn't declare the edge ${edge}, so a ${label} record doesn't hold it. Declare the edge in the type's topology, or write an edge it declares (${declared.length === 0 ? "it doesn't declare an edge" : declared.join(", ")}).`,
	);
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
import { NAMESPACE, RDFS_CLASS, RDF_PROPERTY, XSD_BOOLEAN, XSD_DATE, XSD_DATE_TIME, XSD_DECIMAL, XSD_DOUBLE, XSD_INTEGER } from "./vocabularies.js";
import {
	DeclaredLevelsSchema,
	INDEX_LAYOUT,
	DOMAIN_PERSISTED_TYPE,
	topologyEdges,
	GeneratedAtTimeTextSchema,
	HAIBUN_NS,
	HAIBUN_PREFIX,
	fieldIri,
	OfferedCallSchema,
	IndexViewSchema,
	RESOURCE_LABEL,
	isReplyEdge,
	type TRecordNamespace,
	type TRegisteredDomain,
	IncomingTallySchema,
	isSubPropertyOf,
	type TIncomingTally,
	CALL_INVOKE,
	CallInvokeSchema,
	type TCallInvoke,
	HAS_BODY_EDGE,
} from "./resources.js";
import { DOMAIN_UNION, hypermediaDomainMap, refTargetOf } from "./domains.js";
import { jsonSchemaFor } from "./json-schema-of.js";
import { unwrap, unwrapToShape, zodTypeLabel } from "./zod-unwrap.js";
import { ellipsize } from "./util.js";
import { itemAt } from "./item-at.js";

// ============================================================================
// Schemas  (Zod → TypeScript, Zod → JSON Schema, single source of truth)
// ============================================================================

const relValues = Object.values(LinkRelations).map((lr) => lr.rel) as [string, ...string[]];
export const RelSchema = z.enum(relValues);

/** A single persisted-domain property mapped to its ActivityStreams predicate. */
const PropertyConcernSchema = z.object({ term: z.string(), rel: RelSchema });
type TPropertyConcern = z.infer<typeof PropertyConcernSchema>;

/** An outgoing edge with its vocabulary term, classifying rel, and target persisted label. A consumer-declared edge
 *  carries its genuine term (the TEdgeDef iri) under an upper-ontology rel; `rolePriority` orders actor edges. */
const EdgeConcernSchema = z.object({
	term: z.string(),
	rel: RelSchema,
	/** The types at which the edge may point. */
	targets: z.array(z.string()).min(1),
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
});
type TEdgeConcern = z.infer<typeof EdgeConcernSchema>;

/** Complete hypermedia description of a persisted type. */
const HypermediaConcernSchema = z.object({
	domainKey: z.string(),
	label: z.string(),
	idField: z.string(),
	/** ActivityStreams @type  e.g. "as:Note" */
	asType: z.string().optional(),
	/** The classes this type states it is a kind of (`topology.subClassOf`), by which a client finds the type of a contract. */
	subClassOf: z.array(z.string()),
	/** JSON Schema derived from the Zod domain schema at registration time. */
	jsonSchema: z.record(z.string(), z.unknown()),
	properties: z.record(z.string(), PropertyConcernSchema),
	edges: z.record(z.string(), EdgeConcernSchema).default({}),
	/** Fields the server will accept as query filters (the topology's sortColumns). */
	queryable: z.array(z.string()).default([]),
	/** The fields a read may order the type's records by (`sortableFields`), which a store accepts and refuses another. */
	sortable: z.array(z.string()),
	/** The order of a read that doesn't state one: the type's default sort field, descending. */
	defaultOrder: z.object({ field: z.string(), order: z.enum(SORT_ORDER) }).strict(),
	/** The field carrying the type's VALID time, when the thing happened in the world (an email's received time, a
	 *  file's own date; the declared defaultSort), as distinct from generatedAtTime, its INDEXED time. Every time-aware
	 *  consumer reads this one derivation, so an individual places by its own time unless a reader requests indexed time. */
	validTimeField: z.string(),
	/** The property or edge that titles this type (`topology.displayLabel`): a property by its value, an edge by the
	 *  title of the record at which it points. Absent for a type titled by the cross-domain rdfs:label / as:name / content. */
	displayLabel: z.string().optional(),
	/** True when declared at runtime (`set of {domain} by …`) vs by a compiled stepper. */
	declared: z.boolean().default(false),
	/** True when the type records actuality itself (`topology.instrumentation`), which a view hides by default. */
	instrumentation: z.boolean().default(false),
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

/** Returns whether the edge `edge` of the type `label` reaches a record of that type, under which a record of it threads. */
/** Whether `edge` reaches a record of the type `label`: it names the type, or reaches a record of any type. */
export const reachesItsType = (label: string, edge: Pick<TEdgeConcern, "targets">): boolean => edge.targets.includes(label) || edge.targets.includes(RESOURCE_LABEL);

/** The order of a threaded type's page by thread, which a read names as its sort: each thread's records together, the threads
 *  ordered by the latest time among their records, newest first, and a thread's records by their own time, oldest first. */
export const THREAD_ORDER = "lastReplyAt";

/** Returns the edges that thread a record of `concern`'s type under another of its type: the edges its index declares, else each of its
 *  reply edges (`isReplyEdge`) that reaches a record of the type. */
export function threadEdgesOf(concern: { label: string; index?: THypermediaConcern["index"]; edges: Readonly<Record<string, Pick<TEdgeConcern, "rel" | "targets">>> }): string[] {
	const declared = concern.index?.threadEdges;
	if (declared !== undefined) return [...declared];
	return Object.entries(concern.edges).flatMap(([field, edge]) => (isReplyEdge(edge.rel) && reachesItsType(concern.label, edge) ? [field] : []));
}

/** The label of the tally of a type's replies, which the index counts where a type threads by a reply edge. */
export const REPLIES_TALLY_LABEL = "Replies";

/** Returns the edges of `from` that a tally over `tally.edgeRel` counts: each edge of that rel, and each of a rel below it where the
 *  tally counts sub-properties. */
export function tallyEdgesOf(from: Pick<THypermediaConcern, "edges">, tally: Pick<TIncomingTally, "edgeRel" | "includeSubProperties">): string[] {
	return Object.entries(from.edges).flatMap(([field, edge]) =>
		edge.rel === tally.edgeRel || (tally.includeSubProperties === true && isSubPropertyOf(edge.rel, tally.edgeRel)) ? [field] : [],
	);
}

/** Returns the edges of `from` that a tally counts and that reach a record of the type `label`, so a count joins those edges alone. */
export function tallyEdgesReaching(from: Pick<THypermediaConcern, "edges">, tally: Pick<TIncomingTally, "edgeRel" | "includeSubProperties">, label: string): string[] {
	return tallyEdgesOf(from, tally).filter((field) => {
		const edge = from.edges[field];
		return edge !== undefined && reachesItsType(label, edge);
	});
}

/** Returns the tallies a card of `concern`'s type counts: the ones it declares, and a tally of the records of its type that thread
 *  under it for each rel of its thread edges that a declared tally of its type doesn't count. Thread edges of one rel take one tally,
 *  named by the first of them. */
export function talliesOf(concern: Pick<THypermediaConcern, "label" | "edges" | "index" | "incomingTallies">): TIncomingTally[] {
	const declared = concern.incomingTallies;
	const counted = new Set(declared.filter(({ fromLabel }) => fromLabel === concern.label).flatMap((tally) => tallyEdgesOf(concern, tally)));
	const threads = threadEdgesOf(concern);
	const rels = new Set<string>();
	const threading = Object.entries(concern.edges).flatMap(([field, edge]) => {
		if (!threads.includes(field) || counted.has(field) || rels.has(edge.rel)) return [];
		rels.add(edge.rel);
		return [{ id: field, fromLabel: concern.label, edgeRel: edge.rel, label: isReplyEdge(edge.rel) ? REPLIES_TALLY_LABEL : field }];
	});
	return [...declared, ...threading];
}

/** Returns the types whose records a card of `concern`'s type reads: the type's own, the bodies its records hold, the records its tallies
 *  count, and the types whose changes its links state they follow. A change to a record of any of them changes a card. */
export function cardReadsOf(concern: Pick<THypermediaConcern, "label" | "edges" | "index" | "incomingTallies" | "links">): string[] {
	const bodies = Object.values(concern.edges).flatMap((edge) => (edge.rel === HAS_BODY_EDGE ? edge.targets : []));
	const changing = Object.values(concern.links).flatMap((link) => (link.changedBy === undefined ? [] : link.changedBy));
	return [...new Set([concern.label, ...bodies, ...talliesOf(concern).map(({ fromLabel }) => fromLabel), ...changing])];
}

/** Throws where a tally of `concern`'s type names a type, an edge or a property the catalog doesn't hold, a link the type doesn't
 *  offer, or an id another of its tallies holds, the replies `talliesOf` adds among them. */
function assertTallies(concern: THypermediaConcern, persisted: Readonly<Record<string, THypermediaConcern>>): void {
	const seen = new Set<string>();
	for (const { id } of talliesOf(concern)) {
		if (seen.has(id)) throw new Error(`the tally ${id} of ${concern.label} has the id of another of its tallies, or of the replies it threads by`);
		seen.add(id);
	}
	for (const tally of concern.incomingTallies) {
		const where = `the tally ${tally.id} of ${concern.label}`;
		const from = persisted[tally.fromLabel];
		if (from === undefined) throw new Error(`${where} counts ${tally.fromLabel} records, a type the catalog doesn't hold`);
		if (tallyEdgesReaching(from, tally, concern.label).length === 0)
			throw new Error(`${where} counts ${tally.fromLabel} records by ${tally.edgeRel}, and ${tally.fromLabel} doesn't declare an edge of it to ${concern.label}`);
		if (tally.groupByProperty !== undefined && from.properties[tally.groupByProperty] === undefined)
			throw new Error(`${where} groups by ${tally.groupByProperty}, which isn't a property of ${tally.fromLabel}`);
		if (tally.actorEdgeRel !== undefined && tallyEdgesOf(from, { edgeRel: tally.actorEdgeRel }).length === 0)
			throw new Error(`${where} names the actor edge ${tally.actorEdgeRel}, which ${tally.fromLabel} doesn't declare`);
		const unoffered = [tally.actLink, tally.undoLink].filter((link): link is string => link !== undefined && concern.links[link] === undefined);
		if (unoffered.length > 0) throw new Error(`${where} names the link ${unoffered.join(", ")}, which ${concern.label} doesn't offer`);
	}
}

/** Throws where the index declaration of the type `label` names a thread edge or a card slot the type doesn't declare, a thread edge
 *  that doesn't reach a record of the type, or a thread default without a thread edge. */
function assertIndexView(concern: Pick<THypermediaConcern, "label" | "domainKey" | "edges" | "properties" | "index">): void {
	const { label, domainKey, index } = concern;
	if (index === undefined) return;
	for (const field of index.threadEdges === undefined ? [] : index.threadEdges) {
		const edge = concern.edges[field];
		if (edge === undefined) throw new Error(`persisted domain "${label}" (${domainKey}) threads by "${field}", which isn't one of its edges`);
		if (!reachesItsType(label, edge))
			throw new Error(`persisted domain "${label}" (${domainKey}) threads by "${field}", which reaches ${edge.targets.join(", ")} and not a ${label}`);
	}
	if (index.defaultLayout === INDEX_LAYOUT.thread && threadEdgesOf(concern).length === 0)
		throw new Error(`persisted domain "${label}" (${domainKey}) opens its index as a thread, and doesn't have an edge that reaches a ${label}: declare one in index.threadEdges`);
	for (const field of Object.values(index.cardSlots === undefined ? {} : index.cardSlots))
		if (concern.properties[field] === undefined && concern.edges[field] === undefined)
			throw new Error(`persisted domain "${label}" (${domainKey}) shows "${field}" on its cards, which isn't one of its properties or edges`);
}

/**
 * Reference-domain concern: a non-persisted composite whose `topology.ranges.id`
 * points at a persisted domain. The client uses this to recognise inputs that
 * should render as a persisted-individual picker instead of a typed-from-scratch composite.
 * Built by `individualRefDomain(refKey, targetKey, id, description)` in `domains.ts`.
 */
const ReferenceConcernSchema = z.object({ refDomain: z.string(), targetDomain: z.string(), targetPersistedAs: z.string().optional() });
type TReferenceConcern = z.infer<typeof ReferenceConcernSchema>;

/** All concerns emitted by a running server. */
export const ConcernCatalogSchema = z.object({ persisted: z.record(z.string(), HypermediaConcernSchema), references: z.record(z.string(), ReferenceConcernSchema).default({}) });
export type TConcernCatalog = z.infer<typeof ConcernCatalogSchema>;

// ============================================================================
// Builder
// ============================================================================

/**
 * Build a ConcernCatalog from world.domains after getConcerns has run.
 * Non-persisted domains (without topology.persistedAs) are skipped.
 * Persisted domains are validated: id, properties, and valid rels are required. Each schema field is a property or an
 * edge, and a property doesn't map to `tag` where a relation is named for it.
 */
export function buildConcernCatalog(domains: Record<string, TRegisteredDomain>): TConcernCatalog {
	const persisted: Record<string, THypermediaConcern> = {};

	for (const [domainKey, domain] of Object.entries(domains)) {
		if (!isPersisted(domain.topology)) continue;
		const topology = domain.topology;
		const label = topology.persistedAs;

		if (!topology.id) throw new Error(`persisted domain "${label}" (${domainKey}) is missing required "id" field`);
		if (!topology.properties || Object.keys(topology.properties).length === 0) throw new Error(`persisted domain "${label}" (${domainKey}) doesn't have properties`);

		const propertiesByRel = new Map([...Map.groupBy(Object.entries(topology.properties), ([, def]) => relOf(def))].map(([rel, held]) => [rel, held.map(([field]) => field)]));

		const identifierFields = propertiesByRel.get(LinkRelations.IDENTIFIER.rel) ?? [];
		if (identifierFields.length === 0) throw new Error(`persisted domain "${label}" (${domainKey}) doesn't have a property with rel "${LinkRelations.IDENTIFIER.rel}"`);

		const generatedFields = propertiesByRel.get(LinkRelations.GENERATED_AT_TIME.rel) ?? [];
		if (generatedFields.length === 0) throw new Error(`persisted domain "${label}" (${domainKey}) doesn't have a property with rel "${LinkRelations.GENERATED_AT_TIME.rel}"`);
		if (generatedFields.length > 1)
			throw new Error(
				`persisted domain "${label}" (${domainKey}) declares ${generatedFields.length} properties with rel "${LinkRelations.GENERATED_AT_TIME.rel}": ${generatedFields.join(", ")}; expected exactly one`,
			);
		const generatedField = itemAt(generatedFields, 0);
		const shape = unwrapToShape(domain.schema);
		if (!shape) throw new Error(`persisted domain "${label}" (${domainKey}) has a schema that isn't an object: a persisted type's value is an object of its fields`);
		assertFieldsNamed(label, domainKey, topology, Object.keys(shape));
		assertFieldsApartFromPrefixes(label, domainKey, topology, Object.keys(shape));
		assertTagUnclaimed(label, domainKey, topology);
		const fieldSchema = shape[generatedField];
		if (!fieldSchema) throw new Error(`persisted domain "${label}" (${domainKey}) maps generatedAtTime rel to "${generatedField}" but the schema doesn't have that field`);
		const probe = fieldSchema.safeParse(undefined);
		if (probe.success && probe.data === undefined)
			throw new Error(`persisted domain "${label}" (${domainKey}) generatedAtTime field "${generatedField}" is .optional(), must be required or have a default`);

		const properties: Record<string, TPropertyConcern> = {};
		for (const [field, propDef] of Object.entries(topology.properties)) {
			const rel = relOf(propDef);
			if (!REL_CONTEXT[rel]) throw new Error(`persisted domain "${label}" property "${field}" has unknown rel "${rel}"`);
			properties[field] = { term: fieldTermOf(topology, field), rel };
		}

		const edges: Record<string, TEdgeConcern> = {};
		for (const [edgeField, edgeDef] of Object.entries(topologyEdges(topology))) {
			const rel = declaredEdgeRel(label, edgeField, edgeDef);
			if (!REL_CONTEXT[rel]) throw new Error(`persisted domain "${label}" edge "${edgeField}" has unknown rel "${rel}"`);
			edges[edgeField] = {
				term: fieldTermOf(topology, edgeField),
				rel,
				targets: edgeRanges(edgeDef),
				...(edgeDef.rolePriority !== undefined ? { rolePriority: edgeDef.rolePriority } : {}),
				...(edgeDef.label !== undefined ? { label: edgeDef.label } : {}),
				...(edgeDef.roleNoun !== undefined ? { roleNoun: edgeDef.roleNoun } : {}),
				...(edgeDef.owns === undefined ? {} : { owns: edgeDef.owns }),
				...(edgeDef.reference === undefined ? {} : { reference: edgeDef.reference }),
				...(edgeDef.functional === undefined ? {} : { functional: edgeDef.functional }),
			};
		}

		assertBoundPrefixes(label, domainKey, topology);

		if (topology.displayLabel !== undefined && properties[topology.displayLabel] === undefined && edges[topology.displayLabel] === undefined)
			throw new Error(`persisted domain "${label}" (${domainKey}) declares displayLabel "${topology.displayLabel}", which isn't one of its properties or edges`);

		// The domain's own description, carried onto its served schema: a type describes itself ONCE, and every surface:
		// the type's view, a product's `_description`, a step's tool schema, reads that one text. A `.describe()` on the
		// schema would be a second description of the same type, free to drift from the one a reader is shown. Spread, never
		// mutated: jsonSchemaFor memoizes by schema identity, and schemas are shared.
		const jsonSchema = { ...jsonSchemaFor(`type ${label}`, domain.schema, "output"), description: domain.description };

		persisted[label] = HypermediaConcernSchema.parse({
			domainKey,
			label,
			idField: topology.id,
			...(topology.type ? { asType: topology.type } : {}),
			subClassOf: topology.subClassOf === undefined ? [] : [topology.subClassOf].flat(),
			jsonSchema,
			properties,
			edges,
			...displayLabelOf(topology),
			queryable: queryableFields({ schema: domain.schema, topology }),
			sortable: sortableFields({ schema: domain.schema, topology }),
			defaultOrder: { field: sortFieldOf(topology), order: DEFAULT_SORT_ORDER },
			validTimeField: sortFieldOf(topology),
			declared: !!domain.ui?.declared,
			instrumentation: topology.instrumentation === true,
			...(domain.ui ? { ui: domain.ui } : {}),
			links: topology.links === undefined ? {} : topology.links,
			description: domain.description,
			...(topology.index === undefined ? {} : { index: IndexViewSchema.parse(topology.index) }),
			incomingTallies: topology.incomingTallies === undefined ? [] : topology.incomingTallies,
		});
		assertIndexView(persisted[label]);
	}
	for (const concern of Object.values(persisted)) assertTallies(concern, persisted);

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

	return { persisted, references };
}

// ============================================================================
// Inverse of the @context emission: a JSON-LD @context → a persisted domain's
// topology + Zod schema, so a type can be declared in a feature (`set of {domain} by …`)
// instead of a bespoke stepper. A type IS a domain with a hypermedia topology.
// ============================================================================

const IRI_TO_REL: Record<string, TRel> = Object.fromEntries(Object.entries(REL_CONTEXT).map(([rel, iri]) => [iri, rel as TRel]));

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

/**
 * The members a view holds, as the block a page carries states them.
 *
 * A view describes what a reader is looking at while they look at it. A store doesn't persist it, so it doesn't carry a vocabulary
 * type: a type states what a persisted resource is. It keeps its `@id`, since a reader of the block reads statements
 * about that subject, and every projection this system makes stays JSON-LD compatible. `items` holds the members, in the
 * order the view states for reading, and `totalItems` states how many the view holds.
 *
 * A collection built through `viewCollection` states its `name` and its count. A page's summary of a view states its
 * members under `items` and may state a name or a count. A page that carries fewer members states the page terms.
 */
export const ViewCollectionSchema = z.looseObject({
	"@id": z.string().min(1),
	name: z.string().min(1).optional(),
	items: z.array(z.unknown()),
	totalItems: z.number().int().nonnegative().optional(),
});
export type TViewCollection = z.infer<typeof ViewCollectionSchema>;

/** The terms a page of a view states beside the members it carries. `partOf` names the source view of the members.
 *  `next` holds the call that reads the members the page doesn't carry. */
export const PAGE_TERMS = { partOf: "partOf", next: "next" } as const;

/** A call a link names: the step it runs, by method, and the parameters it takes. A view's `next` is one, and so is the
 *  link a record offers to read it. */
export const CallLinkSchema = z.object({
	method: z.string(),
	params: z.record(z.string(), z.unknown()).optional(),
	/** What following the link does, where a reader is offered it: a link that states it is one a page offers as a control. */
	summary: z.string().optional(),
	/** How a page runs the call, where the call a record offers states it. */
	invoke: CallInvokeSchema.optional(),
	/** Whether a record's card shows the call first. */
	primary: z.literal(true).optional(),
});
export type TCallLink = z.infer<typeof CallLinkSchema>;

/** A link to a step that takes a record: the step's description as its summary, whether it reads or acts, the action a caller
 *  holds to call it, and whether it is a kaname step of the record's type, which a viewport shows first. */
/** What a step a link names does: it reads, or it acts. */
export const STEP_ASKS = { read: "read", act: "act" } as const;

export const StepLinkSchema = CallLinkSchema.extend({
	summary: z.string(),
	asks: z.enum([STEP_ASKS.read, STEP_ASKS.act]),
	capability: z.string(),
	kaname: z.literal(true).optional(),
});
export type TStepLink = z.infer<typeof StepLinkSchema>;

/** A step offered on a record: its verb phrase as a control's label, how many inputs remain to be filled, and an optional link relation. */
export const RecordStepSchema = StepLinkSchema.extend({
	verb: z.string().min(1),
	unboundCount: z.number().int().nonnegative(),
	rel: z.string().optional(),
	invoke: CallInvokeSchema,
	primary: z.literal(true).optional(),
});
export type TRecordStep = z.infer<typeof RecordStepSchema>;

/**
 * Returns how a page runs a step a record offers: a read whose inputs the record fills runs at once, and a call states it runs at
 * once (`direct`) where the record fills its inputs, or with one field in place (`inline`) where one input remains. Another call
 * opens its step's form. Throws where a call states a way its step's inputs don't fit, since a page wouldn't run it as stated.
 */
export function invokeOf(step: Pick<TRecordStep, "method" | "asks" | "unboundCount">, stated: TCallInvoke | undefined): TCallInvoke {
	if (stated === CALL_INVOKE.direct && step.unboundCount !== 0)
		throw new Error(`a call to ${step.method} states it runs at once, and ${step.unboundCount} of its inputs remain for a reader to fill`);
	if (stated === CALL_INVOKE.inline && step.unboundCount !== 1)
		throw new Error(`a call to ${step.method} states a reader fills its one input in place, and ${step.unboundCount} of its inputs remain`);
	if (stated !== undefined) return stated;
	return step.asks === STEP_ASKS.read && step.unboundCount === 0 ? CALL_INVOKE.direct : CALL_INVOKE.form;
}

/** Returns the link to a step, from what its declaration states, with `params` naming the record it takes. */
export const stepLinkOf = (
	step: { method: string; description: string; read: boolean; capability: string; kaname: boolean; contract?: TContractSentences },
	params?: Record<string, unknown>,
): TStepLink => ({
	method: step.method,
	...(params === undefined ? {} : { params }),
	summary: describedWithContract(step),
	asks: step.read ? STEP_ASKS.read : STEP_ASKS.act,
	capability: step.capability,
	...(step.kaname ? { kaname: true } : {}),
});

/**
 * The fields that hold a read's count: how many records it found, and whether it stopped at a ceiling rather than
 * reaching the end.
 *
 * Counting every record of a type is work that grows with the records, so a read counts to a ceiling and stops. A total
 * that stopped there is a floor, and a total that reached the end is exact. Stating both apart lets a reader say "more
 * than this" and ask again another way, where a bare number reads as a count without a source.
 */
export const CountedFields = { total: z.number().int().nonnegative(), saturated: z.boolean() };
export const CountedSchema = z.object(CountedFields);
export type TCounted = z.infer<typeof CountedSchema>;

/** A count that reached the end of what it counted, so the total is exact. */
export const counted = (total: number): TCounted => ({ total, saturated: false });

/** A count read against the ceiling it was allowed. Reaching the ceiling states a floor rather than a total. */
export const countedTo = (total: number, ceiling: number): TCounted => ({ total, saturated: total >= ceiling });

/** A count as a reader is told it: "or more" where the count stopped at its ceiling, since a stopped count is a floor. */
export const statedTotal = ({ total, saturated }: TCounted): string => (saturated ? `${total} or more` : String(total));

/** The most rows a store returns for one page read. A store reads each page in one statement. The largest page a client
 *  reads is a run's window of 10,000 records of one type. A client reads a longer span as several pages. */
export const MAX_PAGE_ROWS = 10_000;

/** Returns `limit` where it is a whole number from 1 to `MAX_PAGE_ROWS`. Throws an error that names `method` otherwise, so
 *  a store doesn't return a shorter page than its caller requested. */
export function pageLimit(method: string, limit: number): number {
	if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_ROWS)
		throw new Error(`${method} rejects a limit of ${limit} rows: a page holds 1 to ${MAX_PAGE_ROWS} rows. A client reads a longer span as several pages.`);
	return limit;
}

/** The most records a count reaches. A count that reaches it states a floor and `saturated`. Every store counts to this
 *  ceiling, so a page states one count whichever store returns it. */
export const COUNT_CEILING = 1_000;

/** A page of records with the count of the read that returned it. */
export type TCountedPage<T> = { vertices: readonly T[] } & TCounted;

/** Where a paged read starts: at an offset, or after an id of one type in the order of its ids, ascending. A keyset start reads
 *  each later page after the id `cursorOf` returns for the last record of the page before. The empty id starts at the first record. */
export type TPageStart<T> = { offset: number } | { after: string; cursorOf: (row: T) => string };

/** Reads `count` records from `start` in pages of at most `size` records, in order: `readPage` reads `limit` records from where
 *  each page starts. Stops at the first page shorter than its limit, which is the end of the data. Returns the records with the
 *  last page's count. A keyset read states the same order on every page, so a record written or removed between two pages
 *  doesn't move another past the read. */
export async function readInPages<T, S extends { offset: number } | { after: string }>(
	readPage: (at: S, limit: number) => Promise<TCountedPage<T>>,
	start: S & TPageStart<T>,
	count: number,
	size: number,
): Promise<{ vertices: T[] } & TCounted> {
	pageLimit("readInPages", size);
	const vertices: T[] = [];
	let last = counted(0);
	let at = start;
	while (vertices.length < count) {
		const limit = Math.min(size, count - vertices.length);
		const page = await readPage(at, limit);
		vertices.push(...page.vertices);
		last = { total: page.total, saturated: page.saturated };
		if (page.vertices.length < limit) break;
		at = "cursorOf" in at ? { ...at, after: at.cursorOf(itemAt(page.vertices, page.vertices.length - 1)) } : { ...at, offset: at.offset + limit };
	}
	return { vertices, ...last };
}

/** A view's members, validated as the block is built, so every view states them the one way. `totalItems` counts the
 *  members given, unless the view states that it holds more. */
export function viewCollection(states: { id: string; name: string; items: ReadonlyArray<unknown>; totalItems?: number; stated?: Record<string, unknown> }): TViewCollection {
	const { id, name, items, totalItems, stated } = states;
	return ViewCollectionSchema.parse({ ...stated, "@id": id, name, items: [...items], totalItems: totalItems ?? items.length });
}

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
/** The kind of a field a declaration states by its XSD `@type`: a string where it leaves `@type` out. Throws for a type TYPE_KINDS doesn't
 *  store, which a misspelled `@type` would otherwise store as text. */
const kindOf = (typeHint?: string) => {
	if (typeHint === undefined) return STRING_KIND;
	const kind = TYPE_KINDS[typeHint];
	if (kind === undefined)
		throw new Error(`@type ${typeHint} isn't one of the XSD types a declaration stores (${Object.keys(TYPE_KINDS).join(", ")}); name one, or leave @type out`);
	return kind;
};
/** The kind of a field a declaration doesn't type. */
const STRING_KIND = { zod: () => z.string(), sql: "TEXT" };

/**
 * Build a persisted domain's topology + schema from a JSON-LD `@context` (inverse of the emission above).
 * The field mapped to `@id` is the identifier (required: a persisted type is invalid without one);
 * entries with a `range` are edges; others are properties whose rel comes from the IRI (canonical
 * REL_CONTEXT vocabulary). `published` (structural timeline field) is auto-injected if absent;
 * `@queryable` fields become typed sortColumns. `@disjointWith` names the declared types that don't share a record with it,
 * declared in `declaredIn`.
 */
export function hypermediaDomainFromContext(domainName: string, doc: THypermediaContext, declaredIn: string): { topology: THypermediaTopology; schema: z.ZodType } {
	const ctx = doc["@context"];
	const properties: Record<string, TRel> = {};
	const edges: Record<string, { range: string; rel: TRel }> = {};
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
		if (!rel) throw new Error(`set of ${domainName}: unknown rel IRI "${obj["@id"]}" for "${field}" (not in the link-relation vocabulary)`);
		if (obj.range) {
			edges[field] = { range: obj.range, rel };
			continue;
		}
		const kind = kindOf(obj["@type"]);
		properties[field] = rel;
		fields[field] = kind.zod();
		sqlKinds[field] = kind.sql;
	}
	if (!idField) throw new Error(`set of ${domainName}: declaration needs an @id field: a type is invalid without an identifier`);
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
			if (kind === undefined) throw new Error(`set of ${domainName}: @queryable names ${f}, which its @context doesn't declare; declare it, or remove it from @queryable`);
			return [f, kind];
		}),
	);
	const topology: THypermediaTopology = {
		persistedAs: domainName,
		id: idField,
		accessLevel: doc["@accessLevel"],
		properties,
		...(Object.keys(edges).length ? { edges } : {}),
		...(queryable.length ? { sortColumns } : {}),
		...(doc["@disjointWith"] === undefined ? {} : { disjointWith: { types: doc["@disjointWith"], declaredIn } }),
	};
	// A step-declared type is persisted like any stepper-declared one, so its records state the level every persisted
	// type carries, and registration adds the property that states it.
	return { topology, schema: PersistedVertexSchema.extend(fields).strict() };
}

// ============================================================================
// Resource rels, rel-to-field lookups per persisted type
// ============================================================================

/** Rel-to-field lookup for resource types. Derived from topology at runtime. */
export type ResourceRels = {
	types: string[];
	field(type: string, rel: string): string | undefined;
	idField(type: string): string;
	createdField(type: string): string;
	nameField(type: string): string | undefined;
	contentField(type: string): string | undefined;
	/** The property or edge that titles this type, where it declares one. */
	titledBy(type: string): TTitledBy | undefined;
	/** Whether the type records actuality itself (`topology.instrumentation`). */
	instrumentation(type: string): boolean;
	/** The fields a store counts the type's removed records by (`topology.countedBy`), empty where it doesn't declare them.
	 *  Throws for a type that isn't declared. */
	countedBy(type: string): readonly string[];
	/** The days a store keeps ended records of the type by `actionStatus` (`topology.retention`), or undefined where it doesn't declare them. */
	retention(type: string): Readonly<Record<string, number>> | undefined;
	/** The sets of properties that two of the type's records don't share (`topology.unique`), empty where it doesn't declare one. */
	uniqueFields(type: string): readonly (readonly string[])[];
	/** The fields a start-up writes in a record of an instrumentation type that an interrupted actuality left without an end,
	 *  or undefined where the type doesn't state an end. */
	ending(type: string): TEnding | undefined;
	fields(type: string): Record<string, string>;
	schema(type: string): z.ZodType;
};

/** What a start-up writes in a record that an interrupted actuality left without an end: the time it ended, the status that
 *  states it was interrupted, the start-up step that ended it, and the time of writing where the type states one. `actuality`
 *  is the field that names the record's actuality, by the id `actualityFeatureOf` returns. */
export type TEnding = { end: string; status: string; endedBy: string; actuality: string; recordedAt?: string };

/** Returns the ending of an instrumentation type that maps a property to `prov:endedAtTime`, or undefined where it doesn't
 *  map one. Throws where it doesn't also state its status, the step that ended it and its actuality, since a start-up ends
 *  a record an interrupted actuality left open by those fields. */
function endingOf(type: string, topology: THypermediaTopology, fieldByRel: (rel: string) => string | undefined): TEnding | undefined {
	const end = fieldByRel(LinkRelations.ENDED_AT_TIME.rel);
	if (!topology.instrumentation || end === undefined) return undefined;
	const status = fieldByRel(LinkRelations.ACTION_STATUS.rel);
	const endedBy = fieldByRel(LinkRelations.WAS_ENDED_BY.rel);
	const actuality = topology.properties[ACTUALITY_FIELD] === undefined ? undefined : ACTUALITY_FIELD;
	if (status === undefined || endedBy === undefined || actuality === undefined)
		throw new Error(
			`${type} states its end in ${end}, and doesn't map a property to each of ${LinkRelations.ACTION_STATUS.rel}, ${LinkRelations.WAS_ENDED_BY.rel} and ${ACTUALITY_FIELD}. A start-up ends a record that an interrupted actuality left open by its status, the step that ended it and its actuality; declare the three`,
		);
	const recordedAt = fieldByRel(LinkRelations.RECORDED_AT_TIME.rel);
	return { end, status, endedBy, actuality, ...(recordedAt === undefined ? {} : { recordedAt }) };
}

/** Returns `fields`, which `type` declares in `topology.countedBy`. Throws where the type isn't instrumentation, since a
 *  store removes only instrumentation records past its retention, or where a field isn't one a read compares, since a
 *  density reads the counts by its group and filter fields. */
function countedFields(type: string, schema: z.ZodType | undefined, topology: THypermediaTopology, fields: readonly string[]): readonly string[] {
	if (!topology.instrumentation)
		throw new Error(`${type} declares countedBy, and a store counts only the instrumentation records it removes; declare instrumentation or remove countedBy`);
	const queryable = queryableFields({ schema, topology });
	const uncompared = fields.filter((field) => !queryable.includes(field));
	if (uncompared.length > 0)
		throw new Error(`${type} is counted by ${uncompared.join(", ")}, which a read doesn't compare; count it by its queryable fields: ${queryable.join(", ")}`);
	return fields;
}

/** Returns the retention `type` declares by its status field `status`. Throws where the field doesn't state its values as an enum,
 *  where a key isn't one of those values, and where a number of days isn't a whole number above 0, since a store removes the records
 *  of each status the retention names after its days. */
function retentionOf(type: string, schema: z.ZodType, status: string, retention: Readonly<Record<string, number>>): Readonly<Record<string, number>> {
	const field = unwrapToShape(schema)?.[status];
	const inner = field === undefined ? undefined : unwrap(field).inner;
	if (!(inner instanceof z.ZodEnum))
		throw new Error(`${type} declares retention by ${status}, and its schema doesn't state the values of ${status} as an enum; state them with z.enum`);
	const values: readonly unknown[] = inner.options;
	const unheld = Object.keys(retention).filter((key) => !values.includes(key));
	if (unheld.length > 0) throw new Error(`${type} declares retention for ${unheld.join(", ")}, which ${status} doesn't hold; name one of ${values.join(", ")}`);
	const unwhole = Object.entries(retention).filter(([, days]) => !Number.isInteger(days) || days < 1);
	if (unwhole.length > 0)
		throw new Error(`${type} declares retention of ${unwhole.map(([key, days]) => `${days} days for ${key}`).join(", ")}; state the days as a whole number above 0`);
	return retention;
}

/** Returns the sets of properties `type` declares unique. Throws for an empty set or a field its topology doesn't declare as a
 *  property, since a store compares the values a record's properties hold. */
export function uniqueFieldsOf(type: string, topology: THypermediaTopology): readonly (readonly string[])[] {
	const sets = topology.unique === undefined ? [] : topology.unique;
	for (const fields of sets) {
		const undeclared = fields.filter((field) => topology.properties[field] === undefined);
		if (fields.length === 0) throw new Error(`${type} declares an empty unique set; a unique set names one or more of the type's properties`);
		if (undeclared.length > 0)
			throw new Error(
				`${type} declares [${fields.join(", ")}] unique, and ${undeclared.join(", ")} isn't one of its properties; declare it in properties or remove it from the set`,
			);
	}
	return sets;
}

/** Build ResourceRels from world.domains concern metadata. */
export function buildResourceRels(domains: Record<string, TRegisteredDomain>): ResourceRels {
	const types: string[] = [];
	const idFields = new Map<string, string>();
	const relMaps = new Map<string, Record<string, string>>();
	const schemas = new Map<string, z.ZodType>();
	const titledBy = new Map<string, TTitledBy>();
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
		if (topology.instrumentation) instrumentation.add(type);
		const counted = topology.countedBy === undefined ? [] : countedFields(type, domain.schema, topology, topology.countedBy);
		countedBy.set(type, counted);
		uniqueFields.set(type, uniqueFieldsOf(type, topology));
		const rels: Record<string, string> = {};
		for (const [field, def] of topology.properties === undefined ? [] : Object.entries(topology.properties)) {
			rels[field] = relOf(def);
		}
		// Universal rdfs:label: every persisted type may carry a `label` that titles it (the explicit, type-agnostic
		// display label: the affordance for naming a name-less instance, e.g. a Principal/DID). Injected only when the
		// type doesn't declare a `label` field and doesn't already map another field to rdfs:label; inert until a vertex sets it.
		if (rels.label === undefined && !Object.values(rels).includes(LinkRelations.LABEL.rel)) rels.label = LinkRelations.LABEL.rel;
		relMaps.set(type, rels);
		const status = fieldByRel(type, LinkRelations.ACTION_STATUS.rel);
		if (topology.instrumentation && status !== undefined && !counted.includes(status))
			throw new Error(
				`${type} states its status in ${status} and isn't counted by it, so the count of a day the retention removes wouldn't state how its records ended; add ${status} to its countedBy`,
			);
		const ending = endingOf(type, topology, (rel) => fieldByRel(type, rel));
		if (ending !== undefined) endings.set(type, ending);
		if (topology.retention === undefined) retentions.set(type, undefined);
		else {
			if (status === undefined) throw new Error(`${type} declares retention by actionStatus, and doesn't map a property to ${LinkRelations.ACTION_STATUS.rel}`);
			if (fieldByRel(type, LinkRelations.ENDED_AT_TIME.rel) === undefined)
				throw new Error(`${type} declares retention by actionStatus, and doesn't map a property to ${LinkRelations.ENDED_AT_TIME.rel}`);
			retentions.set(type, retentionOf(type, domain.schema, status, topology.retention));
		}
	}

	return {
		types,
		field: fieldByRel,
		idField: (type) => {
			const id = idFields.get(type);
			if (!id) throw new Error(`${type} isn't a declared resource type, so it doesn't have an id field; declare the type`);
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
		instrumentation: (type) => instrumentation.has(type),
		countedBy: (type) => {
			const fields = countedBy.get(type);
			if (fields === undefined) throw new Error(`${type} isn't a declared resource type, so it isn't counted by a field; declare the type`);
			return fields;
		},
		retention: (type) => {
			if (!retentions.has(type)) throw new Error(`${type} isn't a declared resource type, so it doesn't declare retention; declare the type`);
			return retentions.get(type);
		},
		uniqueFields: (type) => {
			const sets = uniqueFields.get(type);
			if (sets === undefined) throw new Error(`${type} isn't a declared resource type, so it doesn't declare unique fields; declare the type`);
			return sets;
		},
		ending: (type) => endings.get(type),
		fields: (type) => {
			const rels = relMaps.get(type);
			if (rels === undefined) throw new Error(`${type} isn't a declared resource type, so it doesn't declare fields; declare the type`);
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
 * Property rels searched to derive an individual's display label, split by strength.
 * HEADLINE rels (LABEL, NAME, CONTENT) are the node's own title, returned bare. LABEL
 * (rdfs:label) is first: the explicit, type-agnostic display label any resource may carry
 * it applies where the AS `name` doesn't (a Principal/DID, a cross-vocab node) and an
 * explicit label deliberately overrides the entity's name. WEAK rels (seqPath, schemaObject,
 * context) are provenance pointers, returned prefixed (`field: value`) since the value alone
 * isn't self-describing: they only label a node that doesn't have a better title. `composeDisplayLabel`
 * slots the linked-body preview BETWEEN them: a body-backed node (e.g. a Note with a
 * seqPath) is titled by its body, never by its seqPath. Shared by every cluster producer so
 * priorities can't drift.
 */
/** rdfs:label alone: the reader's explicit display label, which outranks even the type's own declared labeling property. */
const DISPLAY_LABEL_EXPLICIT: ReadonlyArray<{ rel: string; bare: boolean }> = [{ rel: LinkRelations.LABEL.rel, bare: true }];
/** The cross-domain title rels every domain shares, resolved when a type doesn't designate a labeling property of its own. */
const DISPLAY_LABEL_SHARED: ReadonlyArray<{ rel: string; bare: boolean }> = [
	{ rel: LinkRelations.NAME.rel, bare: true },
	{ rel: LinkRelations.CONTENT.rel, bare: true },
];
/** The rels whose field value titles a record. composeDisplayLabel reads them in this order. */
export const TITLE_RELS: readonly string[] = [...DISPLAY_LABEL_EXPLICIT, ...DISPLAY_LABEL_SHARED].map(({ rel }) => rel);
const DISPLAY_LABEL_WEAK: ReadonlyArray<{ rel: string; bare: boolean }> = [
	{ rel: LinkRelations.SEQ_PATH.rel, bare: false },
	{ rel: LinkRelations.SCHEMA_OBJECT.rel, bare: false },
	{ rel: LinkRelations.CONTEXT.rel, bare: false },
];
/**
 * Whether a declared label resolves THROUGH the property, to the label of the individual it points at, rather than
 * reading the property's own value. The rel's declared range determines it, so a type states only WHICH property titles it,
 * never how that property resolves.
 */
/** What titles a type: the property or edge it declares (`topology.displayLabel`), and whether it is an edge, which
 *  titles it by the record at which it points. */
export type TTitledBy = { key: string; through: boolean };

/** Returns the property or edge that titles a type's records: the one the type declares (`topology.displayLabel`), else the
 *  property it declares as its name (`as:name`), such as an email's subject. Each other type is titled record by record. */
export function titledByOf({ displayLabel, edges, properties }: Pick<THypermediaTopology, "displayLabel" | "edges" | "properties">): TTitledBy | undefined {
	if (displayLabel !== undefined) return { key: displayLabel, through: edges?.[displayLabel] !== undefined };
	const named = Object.entries(properties).find(([, def]) => relOf(def) === LinkRelations.NAME.rel)?.[0];
	return named === undefined ? undefined : { key: named, through: false };
}

/** The field that titles a type's records, as a concern of the catalog states it, where the type has one. */
const displayLabelOf = (topology: THypermediaTopology): { displayLabel?: string } => {
	const title = titledByOf(topology);
	return title === undefined ? {} : { displayLabel: title.key };
};

/** A title as a type declares it for one record: for an edge, the title of the record it points at, where it points at one. */
export type TDeclaredTitle = TTitledBy & { linkedLabel?: string };

/** A value as a title: text or a number as it is, a list as its members. */
function titleOfValue(value: unknown): string | undefined {
	if (typeof value === "string") return value.trim() || undefined;
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	if (Array.isArray(value))
		return (
			value
				.map(titleOfValue)
				.filter((member) => member !== undefined)
				.join(", ") || undefined
		);
	return undefined;
}

/** Maximum length for a display label (bytes/chars). Truncated values are suffixed with an ellipsis. */
export const MAX_DISPLAY_LABEL_LEN = 80;

function resolveFromCandidates(
	rels: Record<string, string> | undefined,
	getProperty: (field: string) => unknown,
	candidates: ReadonlyArray<{ rel: string; bare: boolean }>,
): string | undefined {
	if (!rels) return undefined;
	const fieldByRel = new Map<string, string>();
	for (const [field, rel] of Object.entries(rels)) {
		if (!fieldByRel.has(rel)) fieldByRel.set(rel, field);
	}
	for (const candidate of candidates) {
		const field = fieldByRel.get(candidate.rel);
		if (!field) continue;
		const value = getProperty(field);
		if (value === undefined || value === null || value === "") continue;
		return candidate.bare ? String(value) : `${field}: ${String(value)}`;
	}
	return undefined;
}

/** Shortest non-empty trimmed string: the concise linked-body summary, not a large signed or encoded blob. */
function shortestBody(values: ReadonlyArray<string | null | undefined>): string | undefined {
	let best: string | undefined;
	for (const v of values) {
		const s = typeof v === "string" ? v.trim() : "";
		if (s && (best === undefined || s.length < best.length)) best = s;
	}
	return best;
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
	return ellipsize(composeTitle(args), MAX_DISPLAY_LABEL_LEN);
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

/** Returns the text that titles a record by the priority that `composeDisplayLabel` states. The text doesn't start or end
 *  with whitespace. `composeTitle` doesn't bound the text to `MAX_DISPLAY_LABEL_LEN`, so a caller bounds it to its own
 *  length. */
export function composeTitle(args: TTitleSource): string {
	const explicit = resolveFromCandidates(args.rels, args.getProperty, DISPLAY_LABEL_EXPLICIT);
	const declared = explicit ? undefined : resolveDeclaredLabel(args);
	const shared = explicit || declared ? undefined : resolveFromCandidates(args.rels, args.getProperty, DISPLAY_LABEL_SHARED);
	const headline = explicit ?? declared ?? shared;
	const body = headline ? undefined : shortestBody(args.bodyContents ?? []);
	const weak = headline || body ? undefined : resolveFromCandidates(args.rels, args.getProperty, DISPLAY_LABEL_WEAK);
	return (headline ?? body ?? weak ?? args.id).trim();
}

/** The type's declared title resolved to text: the title of the record its edge points at, else its property's value. */
function resolveDeclaredLabel(args: { getProperty: (field: string) => unknown; displayLabel?: TDeclaredTitle }): string | undefined {
	const declared = args.displayLabel;
	if (!declared) return undefined;
	if (declared.through) return declared.linkedLabel?.trim() || undefined;
	return titleOfValue(args.getProperty(declared.key));
}

/**
 * Contents of a subject's linked Body sub-resources, gathered from quads already in
 * memory: for each `hasBody` edge (object typed as the body label) look up that body's
 * content via `contentOfBody`. Feeds `composeDisplayLabel` where the preview must come
 * from quads rather than a server-side index.
 */
function linkedBodyContents(
	subjectQuads: ReadonlyArray<{ object: unknown; objectType?: string }>,
	contentOfBody: (bodySubject: string) => string | undefined,
	bodyLabel: string,
): string[] {
	const out: string[] = [];
	for (const q of subjectQuads) {
		if (q.objectType !== bodyLabel || typeof q.object !== "string") continue;
		const c = contentOfBody(q.object);
		if (typeof c === "string" && c.length > 0) out.push(c);
	}
	return out;
}

type LabelQuad = { predicate: string; object: unknown; objectType?: string };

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
	bodyContentOf: (bodySubject: string) => string | undefined,
	rels: Record<string, string> | undefined,
	declared?: TDeclaredTitle,
): string {
	const bodyContents = type === BODY_LABEL ? [] : linkedBodyContents(subjectQuads, bodyContentOf, BODY_LABEL);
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
 *   container → "select"  (multi-valued structure; select-like control)
 *   literal   → "filter"  (scalar value; filter/text control)
 *
 * Unknown rels default to "filter": the safest neutral rendering.
 */
function linkRelFromSemantic(rel: string): "item" | "filter" | "select" {
	const range = getRelRange(rel);
	if (range === "iri") return "item";
	if (range === "container") return "select";
	return "filter";
}

/** Throws where a schema field isn't a property or an edge of the topology. The store holds such a field and serves it
 *  without a term. */
function assertFieldsNamed(label: string, domainKey: string, topology: THypermediaTopology, fields: string[]): void {
	const unnamed = fields.filter((field) => topology.properties[field] === undefined && topology.edges?.[field] === undefined);
	if (unnamed.length > 0)
		throw new Error(
			`persisted domain "${label}" (${domainKey}) has schema fields that its topology doesn't name: ${unnamed.join(", ")}. Map each field to its relation in topology.properties or topology.edges, or remove it from the schema`,
		);
}

/** Refuses a field named as a prefix the served context binds for the type, since the field's term would replace the prefix's
 *  namespace and every term of the prefix would then expand wrongly. */
function assertFieldsApartFromPrefixes(label: string, domainKey: string, topology: THypermediaTopology, fields: string[]): void {
	const prefixes = namespacesOfType(topology);
	const named = fields.filter((field) => prefixes[field] !== undefined);
	if (named.length > 0)
		throw new Error(
			`persisted domain "${label}" (${domainKey}) names its fields ${named.join(", ")} as prefixes the served context binds, so each field's term would replace its prefix's namespace. Rename each field`,
		);
}

/** Each relation by its rel and by the local name of its IRI. A rel takes precedence over another relation's local name. */
const RELATION_BY_NAME: ReadonlyMap<string, { rel: string; uri: string }> = new Map([
	...Object.values(LinkRelations).map((relation) => [relation.uri.slice(relation.uri.indexOf(":") + 1), relation] as const),
	...Object.values(LinkRelations).map((relation) => [relation.rel, relation] as const),
]);

/** Throws where a property maps to `tag` and a relation's rel or IRI local name is the property's name. `tag` states only
 *  that a record carries a value, and the named relation states what the value is. */
function assertTagUnclaimed(label: string, domainKey: string, topology: THypermediaTopology): void {
	for (const [field, def] of Object.entries(topology.properties)) {
		const named = RELATION_BY_NAME.get(field);
		if (relOf(def) === LinkRelations.TAG.rel && named !== undefined && named.rel !== LinkRelations.TAG.rel)
			throw new Error(
				`persisted domain "${label}" (${domainKey}) maps property "${field}" to "${LinkRelations.TAG.rel}", and the relation "${named.rel}" (${named.uri}) is named for it. Map "${field}" to "${named.rel}"`,
			);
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
function assertBoundPrefixes(label: string, domainKey: string, topology: THypermediaTopology): void {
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
		if (prefix && !bound.has(prefix))
			throw new Error(
				`persisted domain "${label}" (${domainKey}) ${where} names "${term}", but the "${prefix}:" vocabulary is not bound, declare it in topology.namespaces so the served @context resolves it`,
			);
	}
}

/** The vocabularies core itself binds: the standards every domain may name, without declaring them. A consumer's own
 *  prefixes are NOT here: each domain declares those in `topology.namespaces`. ONE source, so what is served and what
 *  `assertBoundPrefixes` accepts cannot drift: a prefix that resolves in the context is exactly one a type may use. */
const SERVED_PREFIXES = ["as", "foaf", "dcterms", "prov", "sec", "did", "sosa", "schema", "oa", "skos", "cito", "earl", "ptr", "ldp", "otel", "rdf", "rdfs", "owl"] as const;
/** Each prefix's namespace, as the served context binds it. */
const namespacesOf = (prefixes: readonly (keyof typeof NAMESPACE)[]): Record<string, string> => Object.fromEntries(prefixes.map((prefix) => [prefix, NAMESPACE[prefix]]));
// A pure call, so a page that doesn't serve a context leaves the namespaces out of its bundle.
const STANDARD_NAMESPACES = /* @__PURE__ */ namespacesOf(SERVED_PREFIXES);

/** Returns the term of a type's field or edge, as the served context names it: the standard term the field declares, or the
 *  term `fieldIri` gives it. Throws where the type doesn't declare the field. */
export function fieldTermOf(topology: THypermediaTopology, field: string): string {
	const property = topology.properties[field];
	if (property !== undefined) return fieldIri(topology, field, relOf(property), propertyIriOf(property));
	const edge = topologyEdges(topology)[field];
	if (edge === undefined) throw new Error(`${topology.persistedAs} doesn't declare the field ${field}. Name a field its topology declares.`);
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

/** Returns the IRI a term names: an absolute IRI as itself, a CURIE through the context's prefixes, and a bare name in the
 *  haibun namespace. Throws where a CURIE's prefix isn't bound in the context. */
export function iriIn(context: Record<string, unknown>, term: string): string {
	if (ABSOLUTE_IRI.test(term)) return term;
	const curie = CURIE.exec(term);
	const [prefix, local] = curie === null ? [HAIBUN_PREFIX, term] : [curie[1], curie[2]];
	const namespace = prefix === undefined ? undefined : context[prefix];
	if (typeof namespace !== "string") throw new Error(`the prefix ${prefix} of ${term} isn't bound in the served @context. Declare it in the type's \`namespaces\`.`);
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

/** A JSON-LD context document: its term map, and the class and property nodes it states. */
type TJsonLdContextDocument = { "@context": Record<string, unknown>; "@graph": Record<string, unknown>[] };

/** Build JSON-LD context from domain topology. Derives URI mappings from domain property rels. A context that states records
 *  binds the records' prefix to their namespace, so a record's `@id` expands through it; haibun's own prefix keeps the
 *  namespace of the serving host. */
export function getJsonLdContext(domains: Record<string, TRegisteredDomain>, haibunNs: string = HAIBUN_NS, records?: TRecordNamespace): TJsonLdContextDocument {
	const context: Record<string, unknown> = { "@version": 1.1, ...STANDARD_NAMESPACES, hbn: haibunNs };
	if (records !== undefined) context[records.prefix] ??= records.namespace;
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
		const node: Record<string, unknown> = { "@id": iri, "@type": RDF_PROPERTY, "hbn:rel": hbnRel };
		if (subProperty !== undefined) node[LinkRelations.SUB_PROPERTY_OF.uri] = iriRef(subProperty);
		propNodes.set(iri, node);
	};
	const subPropertyAxiom = (rel: string | undefined): string | string[] | undefined => {
		const sp = rel ? subPropertyOfRel(rel) : undefined;
		if (sp === undefined) return undefined;
		const parentIri = (parent: string): string => {
			const iri: string | undefined = REL_CONTEXT[parent as TRel];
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
		// served context. First declaration wins; core doesn't declare one of these itself.
		for (const [prefix, iri] of topology.namespaces === undefined ? [] : Object.entries(topology.namespaces)) {
			if (prefix === records?.prefix && iri !== records.namespace)
				throw new Error(
					`${topology.persistedAs} binds ${prefix} to ${iri}, which the records' @ids name under ${records.namespace}. Name the records under a prefix of their own.`,
				);
			context[prefix] ??= iri;
		}
		const scoped: Record<string, unknown> = {};
		const put = (key: string, node: Record<string, unknown>): void => {
			scoped[key] = node;
			offerTopTerm(key, node);
		};
		for (const [prop, def] of Object.entries(topology.properties)) {
			const rel = relOf(def);
			// A field carries the standard term it declares, or else its own term, a subproperty of its rel, so two fields that
			// share a rel stay apart.
			const uri = fieldTermOf(topology, prop);
			const linkRel = linkRelFromSemantic(rel);
			const vocab = propertyVocabOf(def);
			const node: Record<string, unknown> = { "@id": uri };
			if (vocab !== undefined) {
				node["@type"] = "@vocab";
				node["@context"] = { "@vocab": vocab };
			} else if (linkRel === "item") {
				node["@type"] = "@id";
			}
			put(prop, node);
			declareField(uri, linkRel, rel, undefined);
		}
		for (const [edge, edgeDef] of topology.edges === undefined ? [] : Object.entries(topology.edges)) {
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
	for (const [key, { node, consistent }] of topTerm) {
		if (consistent) context[key] = node;
	}
	return { "@context": context, "@graph": [...classNodes, ...propNodes.values()] };
}
