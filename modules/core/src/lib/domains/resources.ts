/**
 * This module declares the vocabulary and topology of the records a graph stores.
 *
 * It defines what a graph resource is, how it is typed, how it links and how access to it is governed. It holds zod
 * schemas, type aliases, vocabulary consts, small pure derivations and write helpers over a quad store. It doesn't
 * import node built-ins, so it runs in a browser.
 *
 * Contents:
 *   - Resource identity (id/type), Access levels, Note vocabulary
 *   - LinkRelations + EdgePredicates: semantic labels for properties and edges (ActivityStreams / JSON-LD)
 *   - TRel / TPropertyDef / TEdgeDef / TDomainTopology: the shape of a node-type declaration
 *   - TDomainDefinition / TRegisteredDomain: how steppers register a domain
 *   - Helpers: getRelRange, getRelPresentation, edgeRel, isSubPropertyOf, isReplyEdge
 *   - Write helpers over a quad store: notes, annotations, and the facts a text's links state
 *
 * The model follows JSON-LD, ActivityStreams and RDF. A node label is a local handle. `type` is the RDF class URI that
 * JSON-LD emits. `id` is the IRI.
 */
import type { DECLARED_AT, TCallSite } from "./declared-at.js";
import { contentAddress } from "./content-address.js";
import { itemAt } from "./item-at.js";
import { stripTrailingSlash } from "./local-origin.js";
import {
	AS_ATTACHMENT,
	AS_ATTRIBUTED_TO,
	AS_AUDIENCE,
	AS_CONTENT,
	AS_CONTEXT,
	AS_IN_REPLY_TO,
	AS_MEDIA_TYPE,
	AS_NAME,
	AS_OBJECT,
	AS_ACTOR,
	AS_PUBLISHED,
	AS_TAG,
	AS_TARGET,
	AS_TO,
	AS_UPDATED,
	AS_URL,
	CITO_CITES,
	CITO_CITES_AS_EVIDENCE,
	DCTERMS_CONFORMS_TO,
	DCTERMS_IDENTIFIER,
	DCTERMS_REPLACES,
	DCTERMS_IS_VERSION_OF,
	DCTERMS_REQUIRES,
	EARL_OUTCOME_PROPERTY,
	OA_ANNOTATION,
	OA_EXACT,
	OA_HAS_BODY,
	OA_HAS_SELECTOR,
	OA_HAS_SOURCE,
	OA_HAS_TARGET,
	OA_PREFIX,
	OA_SUFFIX,
	OWL_DISJOINT_WITH,
	PROV_ENDED_AT_TIME,
	PROV_ENTITY,
	PROV_GENERATED_AT_TIME,
	PROV_INVALIDATED,
	PROV_STARTED_AT_TIME,
	PROV_USED,
	PROV_WAS_ASSOCIATED_WITH,
	PROV_WAS_ATTRIBUTED_TO,
	PROV_WAS_DERIVED_FROM,
	PROV_WAS_ENDED_BY,
	PROV_WAS_GENERATED_BY,
	PROV_WAS_INFORMED_BY,
	PROV_WAS_STARTED_BY,
	RDFS_COMMENT,
	RDFS_IS_DEFINED_BY,
	RDFS_LABEL,
	RDFS_SUB_CLASS_OF,
	RDFS_SUB_PROPERTY_OF,
	RDF_OBJECT,
	RDF_PREDICATE,
	RDF_SUBJECT,
	RDF_VALUE,
	SCHEMA_ACTION_STATUS,
	SCHEMA_ADDITIONAL_TYPE,
	SCHEMA_ALTERNATE_NAME,
	SCHEMA_AUTHOR,
	SCHEMA_DOMAIN_INCLUDES,
	SCHEMA_DURATION,
	SCHEMA_ERROR,
	SCHEMA_IS_PART_OF,
	SCHEMA_IS_RELATED_TO,
	SCHEMA_MENTIONS,
	SCHEMA_OBJECT,
	SCHEMA_RANGE_INCLUDES,
	SCHEMA_REPLACEE,
	SCHEMA_REPLACEMENT,
	SCHEMA_RESULT,
	SCHEMA_SAME_AS,
	SCHEMA_SHA256,
	SCHEMA_STEP,
	SCHEMA_TARGET_COLLECTION,
	SEC_ALLOWED_ACTION,
	SEC_CAPABILITY_ACTION,
	SEC_CAPABILITY_PROPERTY,
	SEC_CONTROLLER_PROPERTY,
	SEC_EXPIRATION,
	SEC_PROOF,
	SEC_PUBLIC_KEY_MULTIBASE,
	SEC_REVOKED,
	SOSA_HAS_RESULT,
	SOSA_MADE_BY_SENSOR,
	SOSA_OBSERVED_PROPERTY,
	SOSA_PHENOMENON_TIME,
	SOSA_RESULT_TIME,
	DID_SERVICE,
	AS_NOTE,
} from "./vocabularies.js";
import * as z from "zod";
import { MEDIA_TYPE } from "./media-types.js";
import { FragmentSchema, isFragment } from "./media-fragments.js";
import type { TListDeclaration, TListItem, TListQuery } from "./lists.js";
import type { TWorld } from "../actuality/domains/world.js";
import type { TRecordType } from "../steps/domains/quad-types.js";
import type { IQuadStore } from "../steps/ports.js";
import { referenceTo, type TRecordName } from "../records/domains/unit.js";
import { quoteOccurrences, type TTextRange } from "./quote-anchor.js";
import { declareDomain } from "./declared-at.js";

// ============================================================================
// Resource identity
// ============================================================================

/**
 * The shape of every identifiable, typed record.
 * `id` is the identifier, emitted as the IRI in JSON-LD. `type` is the RDF class, typically a compact IRI such as
 * "as:Document", which the JSON-LD context maps to `@type`.
 *
 * Field names follow W3C JSON-LD-based data models, with unquoted `id` and `type` as in ActivityStreams 2.0. The context
 * produces the `@id` and `@type` JSON-LD keywords at serialization time.
 */
export const ResourceSchema = z.object({ id: z.string(), type: z.string() });
/** The root node label. It stands for any resource. Use it as an edge range when the target is polymorphic. */
export const RESOURCE_LABEL = "Resource";

/** haibun's canonical vocabulary namespace. It is the base where a request doesn't supply a serving host, and a consumer
 *  publishes a sub-vocabulary under it. A served @context binds `hbn` under the request host instead. */
export const HAIBUN_NS = "https://withhaibun.github.io/ns/";
const HAIBUN_NS_PATH = "/ns/";
/** The @context prefix bound to the haibun namespace. Any other prefix names a separate vocabulary, not haibun's. */
export const HAIBUN_PREFIX = "hbn";
export const HAIBUN_PREFIXES = [HAIBUN_PREFIX] as const;

/** The namespace of the records' IRIs: the @context prefix a record's `@id` states, and the namespace the prefix stands for in
 *  the served context. An application serves its records under its own prefix and namespace, which its context states, and haibun serves
 *  its records under haibun's namespace. */
const RecordNamespaceSchema = z.object({ prefix: z.string().min(1), namespace: z.string().min(1) });
export type TRecordNamespace = z.infer<typeof RecordNamespaceSchema>;
/** The namespace of haibun's records, which an application's runtime replaces with the application's namespace. */
export const HAIBUN_RECORD_NAMESPACE: TRecordNamespace = { prefix: HAIBUN_PREFIX, namespace: HAIBUN_NS };

/** Returns the haibun namespace under a request origin (`https://192.0.2.9:8223` → `…/ns/`), or the canonical stem
 *  without an origin. Pass the result to getJsonLdContext's `haibunNs`. */
export function haibunNsForHost(baseOrigin?: string): string {
	return baseOrigin ? `${stripTrailingSlash(baseOrigin)}${HAIBUN_NS_PATH}` : HAIBUN_NS;
}

// ============================================================================
// Access levels
// ============================================================================

/**
 * The visibility policy for stored resources:
 *   - private: visible only to the resource's owner.
 *   - public: visible to everyone.
 *   - opened: a private resource widened for audit. History keeps the prior state.
 *
 * Query contexts also accept `all`, which means "do not filter by access level". `all` isn't a storage value and
 * applies only at query time.
 */
const ACCESS_LEVELS = ["private", "public", "opened"] as const;
const ACCESS_QUERY_LEVELS = [...ACCESS_LEVELS, "all"] as const;

export const AccessLevelSchema = z.enum(ACCESS_LEVELS, { message: `accessLevel must be one of ${ACCESS_LEVELS.map((v) => `"${v}"`).join(", ")}` });
export type AccessLevel = z.infer<typeof AccessLevelSchema>;
export const Access = AccessLevelSchema.enum;

export const AccessQueryLevelSchema = z.enum(ACCESS_QUERY_LEVELS, { message: `accessLevel (query) must be one of ${ACCESS_QUERY_LEVELS.map((v) => `"${v}"`).join(", ")}` });
export type AccessQueryLevel = z.infer<typeof AccessQueryLevelSchema>;

/** The levels at which a stored type declares its records: one level, or a list of two or more distinct levels. */
export const DeclaredLevelsSchema = z.union([
	AccessLevelSchema,
	z
		.array(AccessLevelSchema)
		.min(2)
		.refine((levels) => new Set(levels).size === levels.length, { message: "each declared level is distinct" }),
]);
export const AccessQuery = AccessQueryLevelSchema.enum;

/**
 * The base schema that every type persisted as a vertex in a quad store extends. Every persisted type states
 * `accessLevel` in its schema and its topology, so every row has a level at read time. A record that doesn't state a
 * level takes a level its type declares at write time, by the rule of `writtenAt`. A type that
 * doesn't declare the property can't classify its records. A store's registration guard enforces the declaration, and
 * this base schema supplies it.
 */
export const SameAsSchema = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]);

export const PersistedVertexSchema = z.object({
	accessLevel: AccessLevelSchema.optional().describe("How widely the record is shared. A record that doesn't state a level is classified by its type at write time."),
	sameAs: SameAsSchema.optional().describe("IRIs that identify the same resource, such as a file:// address of its JSON-LD document."),
});
/** Returns a type's stored schema and the fields every record of the type has, from the schema its declaration states and those
 *  fields' keys: the stored schema doesn't require them, so the topology's `required` and the schema's optionality are one list. */
export function openWorld<Shape extends z.ZodRawShape, K extends keyof Shape & string>(schema: z.ZodObject<Shape>, required: readonly K[]) {
	const optional = Object.fromEntries(required.map((key) => [key, z.optional(schema.shape[key] as Shape[K])])) as { [P in K]: z.ZodOptional<Shape[P]> };
	return { schema: schema.extend(optional), required };
}
/** The time a record was generated, which a record written without one takes as the time it is written: as a date, and as
 *  the ISO text a type declared by its context holds. */
export const GeneratedAtTimeSchema = z.coerce.date().default(() => new Date());
export const GeneratedAtTimeTextSchema = z.string().default(() => new Date().toISOString());
/** Ranks how much of the graph each level lets a reader see, so two levels can be compared. A reader at a level sees
 *  the records at that level and at each narrower level. A private reader sees every record, and a public reader sees
 *  the public records. */
const ACCESS_BREADTH: Record<AccessLevel, number> = { public: 0, opened: 1, private: 2 };

/** Every level, broadest first. */
export const ACCESS_BROADEST_FIRST = (Object.keys(ACCESS_BREADTH) as AccessLevel[]).sort((a, b) => ACCESS_BREADTH[b] - ACCESS_BREADTH[a]);

/** Returns the narrower of the level in force and a requested level. It applies when code inside a scope requests a level of its own. */
export function narrowerAccess(inForce: AccessLevel, asked: AccessLevel): AccessLevel {
	return ACCESS_BREADTH[asked] < ACCESS_BREADTH[inForce] ? asked : inForce;
}

/** Returns the level a record states. A record that doesn't state a level, or states one outside the declared levels,
 *  throws, because a read can't determine how widely the record was meant to be shared. Every write states the level. */
export function statedLevel(level: unknown): AccessLevel {
	if (level === undefined || level === null)
		throw new Error(`a read refuses a record that doesn't state its access level. Write the record through a store that states its type's declared level.`);
	const stated = AccessLevelSchema.safeParse(level);
	if (!stated.success) throw new Error(`a record states the access level ${JSON.stringify(level)}, which isn't one of ${ACCESS_BROADEST_FIRST.join(", ")}`);
	return stated.data;
}

/** Returns whether a read at `asked` may see a record at `level`. Every store applies this rule. A record without a stated
 *  level throws (`statedLevel`). */
export function withinAccess(level: unknown, asked: AccessLevel): boolean {
	return ACCESS_BREADTH[statedLevel(level)] <= ACCESS_BREADTH[asked];
}

/** Returns the levels whose records a read at `seen` returns. A store that applies the rule as a query, and not as a per-record test, calls it. */
export function levelsWithin(seen: AccessLevel): AccessLevel[] {
	return ACCESS_BROADEST_FIRST.filter((level) => withinAccess(level, seen));
}

/** Returns the scope a store read runs at for a requested level. `all` requests every level, and a store reads it at its
 *  widest level. Surfaces share this function, so two surfaces don't scope the same request differently. */
export function storeScopeFor(asked: AccessQueryLevel): AccessLevel {
	return asked === AccessQuery.all ? Access.private : asked;
}

/** Returns the narrower of two ceilings. Either may be absent, and an absent ceiling doesn't bound the read. */
export function narrowerCeiling(inForce: AccessLevel | undefined, asked: AccessLevel | undefined): AccessLevel | undefined {
	if (!inForce) return asked;
	if (!asked) return inForce;
	return narrowerAccess(inForce, asked);
}

// ============================================================================
// Note vocabulary
// ============================================================================

/**
 * A free-text annotation attached to any Resource. Notes thread through IN_REPLY_TO.
 * The discourse edge predicate expresses the speech act as a sub-property of inReplyTo and not as the bare
 * superproperty. `NoteSchema` and `noteDomainDefinition` near the end of this file declare the full Zod schema
 * and domain definition.
 */
export const NOTE_LABEL = "Note";
/** Whether records of `label` are notes: notes about another record, which a thread shows as replies. */
export const isNoteType = (label: string): boolean => label === NOTE_LABEL;
export const NOTE_DOMAIN = "note";

/** Web Annotation node labels for the target side of an annotation (a Note anchored inside a source). They are
 *  declared here so the Note topology can carry a `linksTo` edge to a SpecificResource. Their schemas and domain
 *  definitions follow below. */
export const SPECIFIC_RESOURCE_LABEL = "SpecificResource";
export const TEXT_QUOTE_SELECTOR_LABEL = "TextQuoteSelector";
export const FRAGMENT_SELECTOR_LABEL = "FragmentSelector";

/** A Body holds opaque content of any kind, such as text or JSON, typed by `mediaType`. */
export const BODY_LABEL = "Body";

/** The edge from any resource to a Body sub-resource. */
export const HAS_BODY_EDGE = "hasBody";

/** The edge from a record to the Bodies that hold its text. The record owns them: a write of the record writes them with it, a
 *  read of its unit embeds them with their text, and its removal removes them. */
export const OWNED_BODY = { rel: HAS_BODY_EDGE, range: BODY_LABEL, owns: true } as const;

/**
 * A Reading records one reading of a text that asserts what the text's links state (`prov:Activity`). Each source has
 * one Reading. It names the source it read (`prov:used`), the step that read it and the statements it made. Reading a
 * rewritten text then retracts the statements the previous reading asserted and doesn't retract a statement a person
 * asserted by hand.
 */
export const READING_LABEL = "Reading";

/**
 * A Revision is an earlier state of a part of a record whose type keeps its revisions (`THypermediaTopology.edits`): the part's
 * fields as the store held them before an edit changed them, at the part's level, naming the part by `revisionOf`
 * (`dcterms:isVersionOf`). A store writes it in the unit of the edit, so an edit and its Revision are written together or not at all.
 */
export const REVISION_LABEL = "Revision";

/**
 * A SeqPath is the hierarchical step identifier reified as a graph node.
 *
 * `featureStep.seqPath: number[]` is the hierarchical id within an actuality feature, such as [0,1,2,10] → "0.1.2.10". Step dispatch
 * emits SeqPath quads on step entry and exit, so any structured emission within a step's context can link back to it
 * through LinkRelations.SEQ_PATH.
 */
export const SEQ_PATH_LABEL = "SeqPath";

/** The facts graph. Each record is one product of a step, and links the step that produced it. */
export const FACT_LABEL = "facts";

/** The ontology's two types. A Class record describes a declared type, and a Property record describes a link relation. */
export const CLASS_LABEL = "Class";
export const PROPERTY_LABEL = "Property";

/**
 * The discourse rels. Each speech act is a sub-property of `inReplyTo`.
 * The discourse value is the edge predicate, as in (note, narrate, parent).
 * Writing a discourse edge also writes inReplyTo, which materializes the entailment.
 */
export const DISCOURSE_RELS = ["measure", "narrate", "question", "play", "changeRequest", "grant", "deny", "invoke", "revoke"] as const;
export type TDiscourseRel = (typeof DISCOURSE_RELS)[number];

// ============================================================================
// Link relations & edge predicates (ActivityStreams / JSON-LD vocabulary)
// ============================================================================

/**
 * Link relation types are the set of semantic rels for node properties and edges.
 * Declaration order sets column display priority in result tables.
 *
 * `range` is the predicate's RDF range, the kind of value it points at:
 *   - "iri":       another resource (an IRI or node id). Renders as a navigable item.
 *   - "literal":   a literal value (string, number, date). Renders as a filter.
 *   - "container": a multi-valued structure (bag, list or nested context).
 *                  Renders as a select or select-like control.
 *
 * This is a small subset of RDFS without a reasoner. It keeps `linkRelFromSemantic` a one-line lookup and not a
 * growing chain.
 *
 * Reply and conversation semantics use per-entry `subPropertyOf: "inReplyTo"`, and ancestry checks walk the chain through `isSubPropertyOf`.
 */
/** What a relation reaches: a record by its IRI, a literal value, or a container of records. Each relation names its range through it. */
export const REL_RANGE = { iri: "iri", literal: "literal", container: "container" } as const;
export type TRelRange = (typeof REL_RANGE)[keyof typeof REL_RANGE];

/**
 * The section of a resource's presentation that renders a property carrying this rel. The rel declares its bucket and
 * renderers read it. A bucket describes intent and not audience: every accessor (person, agent, LLM) receives all data,
 * and the bucket names only the layout position.
 *   "summary": the resource's primary identification line, at the top of the card.
 *   "body": the main content area, rendered as an iframe, prose or a structured body.
 *   "governance": control rules about the resource, such as accessLevel and capability bindings. They render in a
 *                  labelled governance section and aren't mixed into content fields.
 * A rel without a presentation renders in the regular field table.
 */
type TRelPresentation = "summary" | "body" | "governance";

/**
 * Optional per-rel metadata, aligned with RDFS:
 *   subPropertyOf: names one parent rel or several (rdfs:subPropertyOf). The rel inherits each parent's semantics
 *                   for ancestry walks.
 *   label: the human-readable display name (rdfs:label). Renderers show it in place of the raw rel string when it
 *                   is set.
 *   icon: a visual badge for the rel. Renderers show it next to the label in references, threads and discourse views.
 */

export const LinkRelations = {
	NAME: { rel: "name", uri: AS_NAME, range: REL_RANGE.literal, presentation: "summary" as TRelPresentation },
	ADDITIONAL_TYPE: { rel: "additionalType", uri: SCHEMA_ADDITIONAL_TYPE, range: REL_RANGE.iri },
	RDF_SUBJECT: { rel: "rdfSubject", uri: RDF_SUBJECT, range: REL_RANGE.iri },
	RDF_PREDICATE: { rel: "rdfPredicate", uri: RDF_PREDICATE, range: REL_RANGE.iri },
	RDF_OBJECT: { rel: "rdfObject", uri: RDF_OBJECT, range: REL_RANGE.iri },
	// schema.org: another name a source states for what `name` names, such as the shorter form a later mention used. A record
	// holds its own name; two records of one individual are linked by sameAs, not by this.
	ALTERNATE_NAME: { rel: "alternateName", uri: SCHEMA_ALTERNATE_NAME, range: REL_RANGE.literal },
	// schema.org: the ordered steps of a HowTo. A saved waypoint's wayfare holds the lines it runs in this rel.
	STEP: { rel: "step", uri: SCHEMA_STEP, range: REL_RANGE.container },
	PUBLISHED: { rel: "published", uri: AS_PUBLISHED, range: REL_RANGE.literal, subPropertyOf: "ganttStart" },
	ATTRIBUTED_TO: { rel: "attributedTo", uri: AS_ATTRIBUTED_TO, range: REL_RANGE.iri, subPropertyOf: "fromActor", rolePriority: 10 },
	// The addressee of an act: a message's recipients, a question's addressee, or the requester to whom a decision responds.
	// It is a toActor member, so an addressed act reads as a message from its attributed agent to its addressee.
	ADDRESSED_TO: { rel: "addressedTo", uri: AS_TO, range: REL_RANGE.iri, subPropertyOf: "toActor", rolePriority: 45 },
	// The actors to which an object is relevant, which ActivityStreams states as `audience` apart from the addressee: the group in
	// which a message is posted, or the verifier for which a presentation is made. It is a toActor member, after the addressee.
	AUDIENCE: { rel: "audience", uri: AS_AUDIENCE, range: REL_RANGE.iri, subPropertyOf: "toActor", rolePriority: 46 },
	CONTEXT: { rel: "groupedAs", uri: AS_CONTEXT, range: REL_RANGE.container },
	UPDATED: { rel: "updated", uri: AS_UPDATED, range: REL_RANGE.literal },
	CONTENT: { rel: "content", uri: AS_CONTENT, range: REL_RANGE.literal, presentation: "body" as TRelPresentation },
	HAS_BODY: { rel: "hasBody", uri: OA_HAS_BODY, range: REL_RANGE.iri, presentation: "body" as TRelPresentation },
	TARGET: { rel: "hasTarget", uri: OA_HAS_TARGET, range: REL_RANGE.iri },
	MEDIA_TYPE: { rel: "mediaType", uri: AS_MEDIA_TYPE, range: REL_RANGE.literal },
	/** The SHA-256 of a Body's forms, which an anchor into the Body's record states as the text it quoted. */
	CONTENT_DIGEST: { rel: "contentDigest", uri: SCHEMA_SHA256, range: REL_RANGE.literal },
	/** The digest of the Bodies of an anchor's source as the anchor's writer read them, which a store compares with the Bodies it holds. */
	SOURCE_DIGEST: { rel: "sourceDigest", uri: "hbn:sourceDigest", range: REL_RANGE.literal },
	IN_REPLY_TO: { rel: "inReplyTo", uri: AS_IN_REPLY_TO, range: REL_RANGE.iri },
	ATTACHMENT: { rel: "attachment", uri: AS_ATTACHMENT, range: REL_RANGE.iri },
	TAG: { rel: "tag", uri: AS_TAG, range: REL_RANGE.literal },
	IDENTIFIER: { rel: "identifier", uri: DCTERMS_IDENTIFIER, range: REL_RANGE.iri },
	URL: { rel: "url", uri: AS_URL, range: REL_RANGE.literal },
	// schema.org: a work references an entity it names but doesn't describe (schema:mentions). A body-bearing individual,
	// such as an email or a document, has this edge to each person, place, organization or other entity extracted from it.
	// An untyped link also states this rel. A link whose text doesn't name a property type still indicates that the text refers to its target.
	MENTIONS: { rel: "mentions", uri: SCHEMA_MENTIONS, range: REL_RANGE.iri },
	// CiTO (Citation Typing Ontology): one work cites another. The refinement states that the citing work offers the cited
	// passage as evidence for its statements. A feature that cites the requirement it exercises states the refinement, so
	// "which requirements are evidenced" is a query over stored facts and not a naming convention.
	CITES: { rel: "cites", uri: CITO_CITES, range: REL_RANGE.iri },
	CITES_AS_EVIDENCE: { rel: "citesAsEvidence", uri: CITO_CITES_AS_EVIDENCE, range: REL_RANGE.iri, subPropertyOf: "cites" },
	// W3C Web Annotation (oa:) anchors an annotation inside its source. An annotating Note's hasTarget points at an
	// oa:SpecificResource. The SpecificResource names the whole document (hasSource) and the anchored segment
	// (hasSelector). The segment is a TextQuoteSelector whose exact, prefix and suffix quote the text, so the anchor
	// remains valid after re-import and re-rendering.
	HAS_SOURCE: { rel: "hasSource", uri: OA_HAS_SOURCE, range: REL_RANGE.iri },
	HAS_SELECTOR: { rel: "hasSelector", uri: OA_HAS_SELECTOR, range: REL_RANGE.iri },
	EXACT: { rel: "exact", uri: OA_EXACT, range: REL_RANGE.literal, presentation: "summary" as TRelPresentation },
	PREFIX: { rel: "prefix", uri: OA_PREFIX, range: REL_RANGE.literal },
	SUFFIX: { rel: "suffix", uri: OA_SUFFIX, range: REL_RANGE.literal },
	// A FragmentSelector locates a part of a document or media by a fragment of its address (rdf:value), in the form the
	// specification it names (dcterms:conformsTo) defines: a PDF's page, a span of audio or video, a region of an image.
	VALUE: { rel: "value", uri: RDF_VALUE, range: REL_RANGE.literal, presentation: "summary" as TRelPresentation },
	CONFORMS_TO: { rel: "conformsTo", uri: DCTERMS_CONFORMS_TO, range: REL_RANGE.iri },
	// A linking annotation (oa:motivation oa:linking) is a cross-reference. The note anchored at one passage points at
	// another passage in the same source. It is an edge from the annotating Note to the linked SpecificResource, so a
	// reader who follows the note reaches the section it references.
	LINKS_TO: { rel: "linksTo", uri: OA_HAS_BODY, range: REL_RANGE.iri },
	// PROV-O: provenance and lineage
	// Entity → the responsible Agent: the party a node is attributed to, or the instance that produced it. It is the
	// provenance attribution edge. It is a role attribution through fromActor, and fromActor is a sub-property of the
	// broad role super-property inRoleOf below. The polymorphic view's HypermediaRole grouping axis therefore derives it
	// (see roleRels).
	WAS_ATTRIBUTED_TO: { rel: "wasAttributedTo", uri: PROV_WAS_ATTRIBUTED_TO, range: REL_RANGE.iri, subPropertyOf: "fromActor", rolePriority: 20 },
	WAS_GENERATED_BY: { rel: "wasGeneratedBy", uri: PROV_WAS_GENERATED_BY, range: REL_RANGE.iri },
	// The record from whose content a record was derived: the document or the message that names a person.
	WAS_DERIVED_FROM: { rel: "wasDerivedFrom", uri: PROV_WAS_DERIVED_FROM, range: REL_RANGE.iri },
	// What an activity read to do its work. A Reading names the text whose links it turned into statements.
	USED: { rel: "used", uri: PROV_USED, range: REL_RANGE.iri },
	// The statements a reading asserted. A later reading of the same source retracts these statements.
	STATED: { rel: "stated", uri: "hbn:stated", range: REL_RANGE.container },
	WAS_INFORMED_BY: { rel: "wasInformedBy", uri: PROV_WAS_INFORMED_BY, range: REL_RANGE.iri, subPropertyOf: "inReplyTo" },
	INVALIDATED: { rel: "invalidated", uri: PROV_INVALIDATED, range: REL_RANGE.iri, subPropertyOf: "inReplyTo" },
	WAS_STARTED_BY: { rel: "wasStartedBy", uri: PROV_WAS_STARTED_BY, range: REL_RANGE.iri, subPropertyOf: "inReplyTo" },
	// The activity that ended another: the step of a start-up that ended a record an interrupted actuality left without an end.
	WAS_ENDED_BY: { rel: "wasEndedBy", uri: PROV_WAS_ENDED_BY, range: REL_RANGE.iri, subPropertyOf: "inReplyTo" },
	STARTED_AT_TIME: { rel: "startedAtTime", uri: PROV_STARTED_AT_TIME, range: REL_RANGE.literal, subPropertyOf: "ganttStart" },
	ENDED_AT_TIME: { rel: "endedAtTime", uri: PROV_ENDED_AT_TIME, range: REL_RANGE.literal, subPropertyOf: "ganttEnd" },
	// The time the system generated this entity's representation. Every persisted object requires it. as:published holds the content's own time.
	GENERATED_AT_TIME: { rel: "generatedAtTime", uri: PROV_GENERATED_AT_TIME, range: REL_RANGE.literal },
	/** The time a record was written, or last rewritten. A reader following actuality orders its records by this time. */
	RECORDED_AT_TIME: { rel: "recordedAtTime", uri: "hbn:recordedAtTime", range: REL_RANGE.literal },
	// SOSA / W3C SSN, observation and sensing
	PHENOMENON_TIME: { rel: "phenomenonTime", uri: SOSA_PHENOMENON_TIME, range: REL_RANGE.literal },
	RESULT_TIME: { rel: "resultTime", uri: SOSA_RESULT_TIME, range: REL_RANGE.literal },
	HAS_RESULT: { rel: "hasResult", uri: SOSA_HAS_RESULT, range: REL_RANGE.container },
	MADE_BY_SENSOR: { rel: "madeBySensor", uri: SOSA_MADE_BY_SENSOR, range: REL_RANGE.iri, subPropertyOf: "inReplyTo" },
	OBSERVED_PROPERTY: { rel: "observedProperty", uri: SOSA_OBSERVED_PROPERTY, range: REL_RANGE.literal },
	// schema.org: action outcomes
	SCHEMA_OBJECT: { rel: "schemaObject", uri: SCHEMA_OBJECT, range: REL_RANGE.literal },
	SCHEMA_RESULT: { rel: "schemaResult", uri: SCHEMA_RESULT, range: REL_RANGE.literal },
	// schema.org: the reason an action failed, stated on that action.
	ERROR: { rel: "error", uri: SCHEMA_ERROR, range: REL_RANGE.literal },
	REPLACEE: { rel: "replacee", uri: SCHEMA_REPLACEE, range: REL_RANGE.literal },
	REPLACEMENT: { rel: "replacement", uri: SCHEMA_REPLACEMENT, range: REL_RANGE.literal },
	ACTION_STATUS: { rel: "actionStatus", uri: SCHEMA_ACTION_STATUS, range: REL_RANGE.literal },
	TARGET_COLLECTION: { rel: "targetCollection", uri: SCHEMA_TARGET_COLLECTION, range: REL_RANGE.literal },
	PART_OF: { rel: "isPartOf", uri: SCHEMA_IS_PART_OF, range: REL_RANGE.iri },
	PRECEDED_BY: { rel: "precededBy", uri: "hbn:precededBy", range: REL_RANGE.iri },
	// Scheduling and Gantt rels for task timing, effort and dependencies. Concrete rels declare a gantt-* upper concept as
	// their parent, so a paint recognises schedulable data through isSubPropertyOf. The concrete vocabulary (PROV, schema,
	// hbn) that supplied each field doesn't matter.
	GANTT_START: { rel: "ganttStart", uri: "hbn:ganttStart", range: REL_RANGE.literal },
	GANTT_END: { rel: "ganttEnd", uri: "hbn:ganttEnd", range: REL_RANGE.literal },
	GANTT_DURATION: { rel: "ganttDuration", uri: "hbn:ganttDuration", range: REL_RANGE.literal },
	GANTT_EFFORT: { rel: "ganttEffort", uri: "hbn:ganttEffort", range: REL_RANGE.literal },
	GANTT_DEPENDS: { rel: "ganttDepends", uri: "hbn:ganttDependsOn", range: REL_RANGE.iri },
	DURATION: { rel: "duration", uri: SCHEMA_DURATION, range: REL_RANGE.literal, subPropertyOf: "ganttDuration" },
	EFFORT: { rel: "effort", uri: "hbn:effort", range: REL_RANGE.literal, subPropertyOf: "ganttEffort" },
	DEPENDS_ON: { rel: "dependsOn", uri: "hbn:dependsOn", range: REL_RANGE.iri, subPropertyOf: "ganttDepends" },
	// haibun-native discourse speech acts. Each is a sub-property of inReplyTo.
	MEASURE: { rel: "measure", uri: "hbn:measure", range: REL_RANGE.iri, subPropertyOf: "inReplyTo", label: "Measure", icon: "📊" },
	NARRATE: { rel: "narrate", uri: "hbn:narrate", range: REL_RANGE.iri, subPropertyOf: "inReplyTo", label: "Narrate", icon: "💬" },
	QUESTION: { rel: "question", uri: "hbn:question", range: REL_RANGE.iri, subPropertyOf: "inReplyTo", label: "Question", icon: "❓" },
	PLAY: { rel: "play", uri: "hbn:play", range: REL_RANGE.iri, subPropertyOf: "inReplyTo", label: "Play", icon: "▶️" },
	CHANGE_REQUEST: { rel: "changeRequest", uri: "hbn:changeRequest", range: REL_RANGE.iri, subPropertyOf: "inReplyTo", label: "Change request", icon: "🙋" },
	GRANT: { rel: "grant", uri: "hbn:grant", range: REL_RANGE.iri, subPropertyOf: "inReplyTo", label: "Grant", icon: "🪪" },
	DENY: { rel: "deny", uri: "hbn:deny", range: REL_RANGE.iri, subPropertyOf: "inReplyTo", label: "Deny", icon: "⛔" },
	INVOKE: { rel: "invoke", uri: "hbn:invoke", range: REL_RANGE.iri, subPropertyOf: "inReplyTo", label: "Invoke", icon: "⚡" },
	REVOKE: { rel: "revoke", uri: "hbn:revoke", range: REL_RANGE.iri, subPropertyOf: "inReplyTo", label: "Revoke", icon: "↩️" },
	// Other haibun-native rels
	SEQ_PATH: { rel: "seqPath", uri: "hbn:seqPath", range: REL_RANGE.iri },
	// The feature document a step was written in, as a path a reader can open. It is a literal location and not the
	// step's identity. The step's identity is its seqPath id. A second `identifier` on one record would state that the
	// record has two names.
	SOURCE_PATH: { rel: "sourcePath", uri: "hbn:sourcePath", range: REL_RANGE.literal },
	// The stepper and action that ran for a step, as `Stepper.action`. The step's text states the request, and this rel states the call.
	CALLED: { rel: "called", uri: "hbn:called", range: REL_RANGE.literal },
	HOST_ID: { rel: "hostId", uri: "hbn:hostId", range: REL_RANGE.literal },
	/** Whether a step ran in this process or on another host. */
	RAN_VIA: { rel: "ranVia", uri: "hbn:ranVia", range: REL_RANGE.literal },
	/** The host that ran a step when another host ran it. */
	RAN_ON: { rel: "ranOn", uri: "hbn:ranOn", range: REL_RANGE.literal },
	ACCESS_LEVEL: { rel: "accessLevel", uri: "hbn:accessLevel", range: REL_RANGE.literal, presentation: "governance" as TRelPresentation },
	MEASUREMENT_KIND: { rel: "measurementKind", uri: "hbn:measurementKind", range: REL_RANGE.literal },
	SHAPE_DIGEST: { rel: "shapeDigest", uri: "hbn:shapeDigest", range: REL_RANGE.container },
	/** A digest of a text field, by which a store indexes a text too long for an index entry. */
	TEXT_DIGEST: { rel: "textDigest", uri: "hbn:textDigest", range: REL_RANGE.literal },
	OUTCOME_REASON: { rel: "outcomeReason", uri: "hbn:outcomeReason", range: REL_RANGE.literal },
	// EARL: how a test or a goal ended. A record states its goal's verdict in this rel.
	OUTCOME: { rel: "outcome", uri: EARL_OUTCOME_PROPERTY, range: REL_RANGE.literal },
	// RDFS terms. Property nodes describe rels with them.
	SUB_PROPERTY_OF: { rel: "subPropertyOf", uri: RDFS_SUB_PROPERTY_OF, range: REL_RANGE.iri },
	SUB_CLASS_OF: { rel: "subClassOf", uri: RDFS_SUB_CLASS_OF, range: REL_RANGE.iri },
	// OWL and RDFS terms a standard vocabulary states of its classes: two classes without a common member, and the vocabulary
	// that defines a class.
	DISJOINT_WITH: { rel: "disjointWith", uri: OWL_DISJOINT_WITH, range: REL_RANGE.iri },
	IS_DEFINED_BY: { rel: "isDefinedBy", uri: RDFS_IS_DEFINED_BY, range: REL_RANGE.iri },
	LABEL: { rel: "label", uri: RDFS_LABEL, range: REL_RANGE.literal },
	DESCRIPTION: { rel: "description", uri: RDFS_COMMENT, range: REL_RANGE.literal },
	// schema.org's domainIncludes and rangeIncludes list the classes a property connects as a union. Several rdfs:domain
	// statements would state their intersection.
	DOMAIN: { rel: "domain", uri: SCHEMA_DOMAIN_INCLUDES, range: REL_RANGE.iri },
	RANGE: { rel: "range", uri: SCHEMA_RANGE_INCLUDES, range: REL_RANGE.iri },
	ICON: { rel: "icon", uri: "hbn:icon", range: REL_RANGE.literal },
	PRESENTATION: { rel: "presentation", uri: "hbn:presentation", range: REL_RANGE.literal },
	// W3C Security (sec:): controllers, delegation, key material and proofs (DID and zcap-LD vocabulary)
	CONTROLLER: { rel: "controller", uri: SEC_CONTROLLER_PROPERTY, range: REL_RANGE.iri },
	/** An endpoint a principal publishes. A reader reaches the deployment through it. DID Core states a controller's
	 *  services this way. */
	SERVICE: { rel: "service", uri: DID_SERVICE, range: REL_RANGE.iri },
	ALLOWED_ACTION: { rel: "allowedAction", uri: SEC_ALLOWED_ACTION, range: REL_RANGE.literal, presentation: "governance" as TRelPresentation },
	CAPABILITY_ACTION: { rel: "capabilityAction", uri: SEC_CAPABILITY_ACTION, range: REL_RANGE.literal, presentation: "governance" as TRelPresentation },
	/** The capability an act was performed under, as ZCAP-LD's invocation names it. */
	CAPABILITY: { rel: "capability", uri: SEC_CAPABILITY_PROPERTY, range: REL_RANGE.iri, presentation: "governance" as TRelPresentation },
	PUBLIC_KEY: { rel: "publicKey", uri: SEC_PUBLIC_KEY_MULTIBASE, range: REL_RANGE.literal },
	EXPIRES: { rel: "expires", uri: SEC_EXPIRATION, range: REL_RANGE.literal },
	REVOKED: { rel: "revoked", uri: SEC_REVOKED, range: REL_RANGE.literal, presentation: "governance" as TRelPresentation },
	PROOF: { rel: "proof", uri: SEC_PROOF, range: REL_RANGE.iri },
	// A record's validity window in general haibun-native terms. Any record can carry one, such as a permit, an offer or a
	// certificate. A consumer whose standard names its own validity terms keeps these rels for behaviour and overrides
	// the served IRI per field (TTermPropertyDef).
	VALID_FROM: { rel: "validFrom", uri: "hbn:validFrom", range: REL_RANGE.literal },
	VALID_UNTIL: { rel: "validUntil", uri: "hbn:validUntil", range: REL_RANGE.literal },
	// The role attribution super-property. It is the broad term over every predicate that names the party to which a node is
	// attributed. It is broader than prov:wasAttributedTo because a role target need not be a prov:Agent. An artifact
	// published to a registry groups under that registry, which is a publication target and not an agent. So
	// prov:wasAttributedTo is a sub-property of inRoleOf and not the reverse. The role grouping axis derives its predicate
	// set from every rel declared subPropertyOf inRoleOf (roleRels below) and every consumer edge declared with an actor
	// rel. The ontology determines the set, and a hand-kept array doesn't.
	IN_ROLE_OF: { rel: "inRoleOf", uri: "hbn:inRoleOf", range: REL_RANGE.iri, abstract: true },
	// Directional actor super-properties under inRoleOf. A sequence needs the direction, and the grouping axis doesn't.
	// fromActor is the source actor of an entity: its creator, sender or responsible agent. toActor is the destination
	// actor: its subject, recipient, addressee, audience or registry. Both are sub-properties of inRoleOf, so every concrete actor rel
	// declared under one is also a role rel, because roleRels derives transitively. The split adds direction and doesn't
	// remove a role rel. An Actor is a prov:Agent ≡ as:Actor ≡ foaf:Agent. Across vocabularies, a sequence reads any entity
	// that carries a fromActor and a toActor as a message from source to target, without per-type rules.
	// Both are abstract. Each is a classification target like inRoleOf and never a written edge label. A consumer's domain
	// declaration uses them as upper ontology pointers. An edge declared `{ rel: "fromActor", iri: "<its own term>" }`
	// classifies under the pointer and serves its own vocabulary IRI, so consumer vocabularies don't appear here.
	FROM_ACTOR: { rel: "fromActor", uri: "hbn:fromActor", range: REL_RANGE.iri, subPropertyOf: "inRoleOf", abstract: true },
	TO_ACTOR: { rel: "toActor", uri: "hbn:toActor", range: REL_RANGE.iri, subPropertyOf: "inRoleOf", abstract: true },
	// Concrete general actor rels. The graph edge label a stepper writes is the rel string, because the role merge
	// matches the quad predicate against the edge label. Each rel declares its direction (fromActor for the source,
	// toActor for the destination) and its rolePriority. The highest-priority role edge names a node's container or lane
	// when the node carries several. Consumer-declared edges share this view ordering and carry their own rolePriority
	// in their domain declarations.
	PERFORMED_BY: { rel: "performedBy", uri: PROV_WAS_ASSOCIATED_WITH, range: REL_RANGE.iri, subPropertyOf: "fromActor", rolePriority: 40 },
	AUTHOR: { rel: "author", uri: SCHEMA_AUTHOR, range: REL_RANGE.iri, subPropertyOf: "fromActor", rolePriority: 30 },
	// The general destination actor: the party or point that receives an activity, such as the endpoint a request calls.
	// Consumers declare their own `toActor` rels (recipient, …). A sequence reads it as the lifeline that
	// receives a message.
	AS_TARGET: { rel: "target", uri: AS_TARGET, range: REL_RANGE.iri, subPropertyOf: "toActor", rolePriority: 40 },
	// The direct object of an act, such as an edit's file. addressedTo holds the act's addressee and target holds its
	// destination.
	AS_OBJECT: { rel: "object", uri: AS_OBJECT, range: REL_RANGE.iri, subPropertyOf: "toActor", rolePriority: 50 },
	// The actor that performs an activity, such as the follower of a Follow, whose object is the actor it follows.
	AS_ACTOR: { rel: "actor", uri: AS_ACTOR, range: REL_RANGE.iri, subPropertyOf: "fromActor", rolePriority: 40 },
	SAME_AS: { rel: "sameAs", uri: SCHEMA_SAME_AS, range: REL_RANGE.iri },
	REQUIRES: { rel: "requires", uri: DCTERMS_REQUIRES, range: REL_RANGE.iri, subPropertyOf: "ganttDepends" },
	REPLACES: { rel: "replaces", uri: DCTERMS_REPLACES, range: REL_RANGE.iri },
	// A revision's record: the earlier state of a record, which an edit of a type that keeps its revisions writes.
	REVISION_OF: { rel: "revisionOf", uri: DCTERMS_IS_VERSION_OF, range: REL_RANGE.iri },
	IS_RELATED_TO: { rel: "isRelatedTo", uri: SCHEMA_IS_RELATED_TO, range: REL_RANGE.iri },
} as const;

/** Every declared relation, keyed by its rel. It is built once because every projected property of every record looks
 *  up its rel, and a lookup would otherwise scan the whole vocabulary. */
const RELATION_BY_REL: ReadonlyMap<string, (typeof LinkRelations)[keyof typeof LinkRelations]> = new Map(Object.values(LinkRelations).map((entry) => [entry.rel, entry]));

/** Returns a rel's RDF range, or undefined for an undeclared rel. */
export function getRelRange(rel: string): TRelRange | undefined {
	return RELATION_BY_REL.get(rel)?.range;
}

/** Returns a rel's declared presentation hint. Clients render a rel that declares one outside the default field table. Other rels render as regular field cells. */
export function getRelPresentation(rel: string): TRelPresentation | undefined {
	return (RELATION_BY_REL.get(rel) as { presentation?: TRelPresentation } | undefined)?.presentation;
}

export type TRel = (typeof LinkRelations)[keyof typeof LinkRelations]["rel"];

/** JSON-LD context mapping: rel → standard URI. Derived from LinkRelations. */
export const REL_CONTEXT: Record<TRel, string> = Object.fromEntries(Object.values(LinkRelations).map(({ rel, uri }) => [rel, uri])) as Record<TRel, string>;

/**
 * Standard edge predicates for graph nodes.
 * Each carries its LinkRelation rel, and predicate→rel resolution reads only this map.
 * Steppers use these as edge keys in getConcerns().edges and in the edges of the units they write.
 */
export const EdgePredicates = {
	from: { rel: LinkRelations.ATTRIBUTED_TO.rel },
	to: { rel: LinkRelations.ADDRESSED_TO.rel },
	cc: { rel: LinkRelations.ADDRESSED_TO.rel },
	author: { rel: LinkRelations.ATTRIBUTED_TO.rel },
	attachment: { rel: LinkRelations.ATTACHMENT.rel },
	hasTarget: { rel: LinkRelations.TARGET.rel },
	inReplyTo: { rel: LinkRelations.IN_REPLY_TO.rel },
	references: { rel: LinkRelations.CONTEXT.rel },
	endpoint: { rel: LinkRelations.URL.rel },
	wasInformedBy: { rel: LinkRelations.WAS_INFORMED_BY.rel },
	invalidated: { rel: LinkRelations.INVALIDATED.rel },
	madeBySensor: { rel: LinkRelations.MADE_BY_SENSOR.rel },
	seqPath: { rel: LinkRelations.SEQ_PATH.rel },
	isPartOf: { rel: LinkRelations.PART_OF.rel },
	precededBy: { rel: LinkRelations.PRECEDED_BY.rel },
	controller: { rel: LinkRelations.CONTROLLER.rel },
	hasBody: { rel: LinkRelations.HAS_BODY.rel },
	mentions: { rel: LinkRelations.MENTIONS.rel },
	hasSource: { rel: LinkRelations.HAS_SOURCE.rel },
	hasSelector: { rel: LinkRelations.HAS_SELECTOR.rel },
	linksTo: { rel: LinkRelations.LINKS_TO.rel },
	used: { rel: LinkRelations.USED.rel },
	wasGeneratedBy: { rel: LinkRelations.WAS_GENERATED_BY.rel },
	wasDerivedFrom: { rel: LinkRelations.WAS_DERIVED_FROM.rel },
	sameAs: { rel: LinkRelations.SAME_AS.rel },
	requires: { rel: LinkRelations.REQUIRES.rel },
	replaces: { rel: LinkRelations.REPLACES.rel },
	isRelatedTo: { rel: LinkRelations.IS_RELATED_TO.rel },
} as const;

type TEdgePredicate = keyof typeof EdgePredicates;

/** Edge predicate name strings. Use `EDGE.from` instead of `"from"`. */
export const EDGE: { [K in TEdgePredicate]: K } = Object.fromEntries(Object.keys(EdgePredicates).map((k) => [k, k])) as {
	[K in TEdgePredicate]: K;
};

/** Resolves a predicate name to its rel. */
export function edgeRel(predicate: string): TRel | undefined {
	return (EdgePredicates as Record<string, { rel: TRel }>)[predicate]?.rel;
}

/** Returns the rel of a topology's edge `field`: the rel the edge states, else the rel its field names, or undefined where the edge
 *  and its field both leave it out. */
export const edgeRelOf = (field: string, edge: { rel?: TRel }): TRel | undefined => (edge.rel === undefined ? edgeRel(field) : edge.rel);

/** Returns the rel of the edge `field` of the type `label`, and throws where the edge leaves its rel out and its field isn't a known
 *  predicate, as the concern catalog and the read declarations refuse such an edge. */
export function declaredEdgeRel(label: string, field: string, edge: { rel?: TRel }): TRel {
	const rel = edgeRelOf(field, edge);
	if (rel === undefined) throw new Error(`persisted domain "${label}" edge "${field}" doesn't have a rel: add it to EdgePredicates or give an explicit rel`);
	return rel;
}

/** Returns a rel's declared parents (rdfs:subPropertyOf). A rel may declare more than one upper concept as its parent.
 *  `subPropertyOf` accepts a single rel or an array, and both forms normalise to a list. Returns an empty list when the rel doesn't declare a parent. */
function superPropertiesOf(rel: string): string[] {
	const sp = (RELATION_BY_REL.get(rel) as { subPropertyOf?: string | string[] } | undefined)?.subPropertyOf;
	return sp === undefined ? [] : Array.isArray(sp) ? sp : [sp];
}

/**
 * An RDFS-style ancestry check. Returns true if `rel` is `ancestorRel` or reaches it transitively through
 * `subPropertyOf` links. `subPropertyOf` is many-valued: a rel can be a sub-property of several upper concepts, such as
 * a start-date rel that is both a temporal instant and a gantt start. This walks the parent DAG and not a single chain.
 * It applies to any rel hierarchy, not only reply semantics. The `seen` set ends the walk on a self-referential or
 * cyclic `subPropertyOf` graph.
 */
export function isSubPropertyOf(rel: string, ancestorRel: string): boolean {
	const seen = new Set<string>();
	const stack: string[] = [rel];
	while (stack.length > 0) {
		const current = stack.pop();
		if (current === undefined || seen.has(current)) continue;
		if (current === ancestorRel) return true;
		seen.add(current);
		stack.push(...superPropertiesOf(current));
	}
	return false;
}

/**
 * Returns whether an edge type (predicate name or rel) is a reply-type link. It walks the `subPropertyOf` chain to
 * `inReplyTo` from the type as a rel, then from the rel that EdgePredicates resolves for the type as a predicate name.
 */
export function isReplyEdge(edgeType: string): boolean {
	const target = LinkRelations.IN_REPLY_TO.rel;
	if (isSubPropertyOf(edgeType, target)) return true;
	const rel = edgeRel(edgeType);
	return rel ? isSubPropertyOf(rel, target) : false;
}

/** Returns the concrete (non-abstract) rels that are transitively `subPropertyOf` `target`. This is the
 *  ontology-derived predicate set for an upper concept. Abstract concepts (inRoleOf, fromActor, toActor) are excluded
 *  because they classify and are never a written edge label. roleRels, fromActorRels and toActorRels call it. */
function concreteSubRelsOf(target: string): ReadonlySet<string> {
	const set = new Set<string>();
	for (const entry of Object.values(LinkRelations)) {
		if ((entry as { abstract?: boolean }).abstract) continue;
		if (isSubPropertyOf(entry.rel, target)) set.add(entry.rel);
	}
	return set;
}

/**
 * Returns the ontology-derived role-attribution predicate set. It holds every core rel that is transitively
 * `subPropertyOf` the broad role super-property `inRoleOf` (performedBy, author, wasAttributedTo, attributedTo, …). A
 * new core role predicate declares `subPropertyOf` in LinkRelations and doesn't need an entry here. A consumer's role
 * predicates don't appear here. They classify through the edges of their domain declarations, whose rel is an actor
 * upper pointer, and the page's catalog derivation merges them with this set. The role merge reads the merged set to assign
 * each node's HypermediaRole (the party it is attributed to) and to form the role containers and swimlanes.
 *
 * The set is unordered. Each entry's declared rolePriority orders a node's role edges when the node carries several.
 * The abstract `inRoleOf` is excluded because it is never a written edge label.
 */
export function roleRels(): ReadonlySet<string> {
	return concreteSubRelsOf(LinkRelations.IN_ROLE_OF.rel);
}

/** Returns the source-side core actor rels (author, performedBy, attributedTo, wasAttributedTo): every concrete core
 *  rel under `fromActor`. Consumer edges such as issuer and holder classify through their domain declarations. A
 *  sequence reads an entity's fromActor as the lifeline that sends a message. */
export function fromActorRels(): ReadonlySet<string> {
	return concreteSubRelsOf(LinkRelations.FROM_ACTOR.rel);
}

/** Returns the target-side actor rels: every concrete core rel under `toActor`. Consumer edges classify through their
 *  domain declarations. A sequence reads an entity's toActor as the lifeline that receives a message. */
export function toActorRels(): ReadonlySet<string> {
	return concreteSubRelsOf(LinkRelations.TO_ACTOR.rel);
}

// ============================================================================
// Hypermedia topology: how a stepper declares a persisted type
// ============================================================================

/**
 * A content property definition. The plain-string form (`TRel`) declares only a property's rel. The object form
 * declares a content-shaped property: its rel, the media type of the form of text it holds and an optional `kind`. The
 * writer partitions such fields from the parent into Body sub-resources linked through hasBody at upsert time.
 *
 * The object form keeps each content field's declaration in one place. It matches the JSON-LD model, where mediaType
 * is data on the Body resource and not on the parent's stored state.
 *
 * `kind` names one Body of the parent, and a field without `kind` holds a form of the parent's one Body. The content fields
 * of one kind are the forms of one text, each in its own media type, such as an email's plain part, its HTML part and the
 * markdown converted from the HTML. The Body's text is the form `BODY_PREFERENCE` orders first, and its other forms are its
 * representations. Two texts are two kinds, such as a tool call's parameters and its result.
 */
type TContentPropertyDef = { rel: "content"; mediaType: string; kind?: string; iri?: string };

/**
 * A property whose vocabulary IRI isn't its rel's default. The rel still determines behaviour (sort, facet,
 * presentation). The served `@context` maps the field to `iri`, so a standards-conformant field carries its own term
 * instead of the placeholder IRI of a catch-all rel. For example, a consumer field `dueDate` maps to `ex:dueDate` under
 * the consumer's declared prefix. `iri` is a CURIE whose prefix the context declares (topology.namespaces).
 */
export type TTermPropertyDef = { rel: TRel; iri: string; vocab?: string };

export type TPropertyDef = TRel | TContentPropertyDef | TTermPropertyDef;

function isContentPropertyDef(def: TPropertyDef | undefined): def is TContentPropertyDef {
	return typeof def === "object" && def !== null && def.rel === "content" && "mediaType" in def;
}

/** A content field a type declares: the field, the media type of the form it holds, and the kind of the Body that holds the form,
 *  where the type states one. */
export type TContentField = { field: string; mediaType: string; kind?: string };

/** Returns the content fields a type's properties declare. A store writes the text of each as a form of a Body the record owns.
 *  Every store then holds a record's content in its Bodies. */
export const contentFieldsOf = (properties: Readonly<Record<string, TPropertyDef>>): TContentField[] =>
	Object.entries(properties).flatMap(([field, def]) =>
		isContentPropertyDef(def) ? [{ field, mediaType: def.mediaType, ...(def.kind === undefined ? {} : { kind: def.kind }) }] : [],
	);

/** Returns the edges a topology declares. A type with a content property owns the Bodies a write partitions its content into,
 *  through `hasBody`, where its topology doesn't declare that edge. */
export function topologyEdges({ properties, edges }: Pick<THypermediaTopology, "properties" | "edges">): Record<string, TEdgeDef> {
	const declared = edges === undefined ? {} : edges;
	return Object.values(properties).some(isContentPropertyDef) && declared[HAS_BODY_EDGE] === undefined ? { [HAS_BODY_EDGE]: OWNED_BODY, ...declared } : declared;
}

/** Returns the vocabulary IRI a property declares (TTermPropertyDef), or undefined where it doesn't declare one and its rel's IRI applies. */
export function propertyIriOf(def: TPropertyDef | undefined): string | undefined {
	return typeof def === "object" && def !== null && "iri" in def ? def.iri : undefined;
}

/** Returns the JSON-LD `@vocab` IRI a property declares for its string values (TTermPropertyDef), when its values name terms in that vocabulary. */
export function propertyVocabOf(def: TPropertyDef | undefined): string | undefined {
	return typeof def === "object" && def !== null && "vocab" in def ? def.vocab : undefined;
}

/** The IRI of a type's field or edge: the standard term it declares, its relation's term where the field is named for its
 *  relation, or else its own in the vocabulary that defines the type's terms, unique to the type and the field. A field's own
 *  property is a subproperty of its relation, so a field that shares a relation with another stays apart from it, and a read of
 *  the relation reaches both. */
export function fieldIri(
	topology: Pick<THypermediaTopology, "persistedAs" | "vocabulary" | "namespaces">,
	field: string,
	rel: TRel | undefined,
	declared: string | undefined,
): string {
	if (declared !== undefined) return declared;
	if (rel !== undefined && field === rel) return REL_CONTEXT[rel];
	const { persistedAs, vocabulary, namespaces } = topology;
	if (vocabulary === undefined) return `${HAIBUN_PREFIX}:${persistedAs}.${field}`;
	if (namespaces?.[vocabulary] === undefined)
		throw new Error(`persisted domain "${persistedAs}" defines its terms in the vocabulary "${vocabulary}", which its namespaces don't bind: add it to namespaces`);
	return `${vocabulary}:${persistedAs}.${field}`;
}

/** The ontology's name of a type's field or edge as a property: the type and the field. */
export const fieldPropertyId = (persistedAs: string, field: string): string => `${persistedAs}.${field}`;

/** Returns the types an edge's range lists. */
export const edgeRanges = (edge: { range: string | string[] }): string[] => (Array.isArray(edge.range) ? edge.range : [edge.range]);

/** An edge definition and its target node type. The rel resolves from EdgePredicates[key]. A domain-specific edge
 *  outside the standard set states an explicit rel. A consumer vocabulary's edge declares an upper ontology pointer as
 *  its rel, such as `fromActor` or `toActor`, and `iri` carries its own term. The edge key is the written edge label,
 *  the rel classifies it and the iri serves it. `rolePriority` orders actor edges when a node carries several, and the
 *  highest names its container or lane. It uses the same scale as the core rels' declared rolePriority. */
export type TEdgeDef = {
	/** The edge's target type, or each type it may target where it has more than one. */
	range: string | string[];
	rel?: TRel;
	iri?: string;
	rolePriority?: number;
	label?: string;
	/** The noun that names this edge's target party: `X issuer→ P` makes P an "Issuer". A view reads it from the
	 *  projection, so the edge that gives a party its role also declares the role's name. */
	roleNoun?: string;
	/** Set where the edge's target may be absent when a record is written. A store writes such an edge to a reference. */
	reference?: boolean;
	/** Set where the edge's target is part of the record, such as a Note's Body. A node embeds each record it owns under the
	 *  edge, and a store writes the record and what it owns in one operation, and removes them together. */
	owns?: true;
	/** Set where a record reaches at most one target by the edge (`owl:FunctionalProperty`), so a write of the edge replaces the
	 *  record's edge to any other. */
	functional?: true;
	/** Set where the edge records what actuality did, as the host an observed request reached does, and not a feature's data. A
	 *  step's contract doesn't list a write of it, since actuality writes it while any step is in progress. */
	observesActuality?: true;
};

/**
 * Per-property domain ranges. Each entry maps a schema field name to another registered domain key and declares that
 * the field's values range over instances of that domain. This is haibun's equivalent of SHACL's `sh:node` and RDFS's
 * `rdfs:range`. It states the kind of value a property carries. The goal resolver reads it to decompose composite
 * inputs into their typed component goals, and the chain view reads it to emit field nodes.
 *
 * It differs from `THypermediaTopology.edges`. Edges declare outgoing graph edges keyed by predicate name, with their
 * own rel and range. Ranges annotate the scalar and nested-object schema fields that `properties` lists with their
 * declared domain. The resolver treats a field without a ranges entry as primitive and resolves it to an `argument`
 * binding.
 */
type TDomainRanges = Record<string, string>;

/** The key that identifies a record: `inverseFunctional` names the field whose value is the record's id, a property two records
 *  don't share, such as a mailbox. `address` lists the fields whose values the id is the content address of, so two records that
 *  state the same values are one record. */
export type TRecordKey = { readonly inverseFunctional: string } | { readonly address: readonly string[] };

/**
 * The hypermedia topology that describes a persisted domain. `persistedAs`, `id` and `properties` are required
 * together. The hypermedia builder validates them, such as the presence of an identifier rel and a published rel.
 */
export type THypermediaTopology = {
	persistedAs: string;
	/** The standard class the type's records are members of, such as `prov:Entity`. The served JSON-LD names the type's own class
	 *  `hbn:<persistedAs>` and states this IRI as its superclass, since several types declare one IRI. */
	type?: string;
	/**
	 * The @context prefix→IRI bindings this type's vocabulary needs beyond the standard prefixes and haibun's own that
	 * core declares. A consumer whose @type or rel IRI uses `foo:Bar` declares `foo` here. getJsonLdContext merges it into
	 * the served context.
	 */
	namespaces?: Record<string, string>;
	/**
	 * The prefix of the vocabulary that defines this type's own terms, such as an application's, which `namespaces` binds. A
	 * field that doesn't declare a standard term is a property of its own in it. haibun's types define theirs in haibun's
	 * vocabulary, so they don't state it. The records' namespace names individuals, so it isn't one.
	 */
	vocabulary?: string;
	/**
	 * The published standard @context documents this type conforms to, as absolute URLs. The served type-scoped
	 * @context references them as a JSON-LD 1.1 array. The URLs come first and this type's own field terms last, so
	 * haibun's definitions take precedence on a collision and the type's full standard vocabulary is expressible. The
	 * schema-graph projection enumerates their terms to show every property a conforming instance may carry and marks
	 * each one that is absent from the data.
	 */
	standardContexts?: string[];
	/**
	 * rdfs:subClassOf: the superclass IRIs of this type. The served JSON-LD states each on the type's class node in
	 * `@graph`, so the type's class entails them. The single-string `@type` carries only the bare label, one navigable
	 * type. A second standards class that a node must satisfy is declared here as an RDFS axiom and doesn't make `@type`
	 * multi-valued. An example is a `sec:Issuer` or `sec:Controller` that is the target of `prov:wasAttributedTo`
	 * (range `prov:Agent`).
	 */
	subClassOf?: string | string[];
	/**
	 * owl:disjointWith: the declared types that don't share a record with this one, for a case a standard vocabulary doesn't
	 * state, and where the declaration was made, a feature's path or a module's name, which an axiom citing it names.
	 */
	disjointWith?: { types: readonly string[]; declaredIn: string };
	id: string;
	/** What identifies a record of the type, each key an owl:hasKey of its own. A store derives a record's id from the first key
	 *  whose fields the record states, and refuses a write that states another id. Absent means a record's id is the value its id
	 *  field states, as a source outside the store names it. */
	keys?: readonly TRecordKey[];
	properties: Record<string, TPropertyDef>;
	edges?: Record<string, TEdgeDef>;
	/** Per-property ranges (sh:node / rdfs:range). See TDomainRanges. */
	ranges?: TDomainRanges;
	/** DB-specific: the sortable columns, each with its SQL type. */
	sortColumns?: Record<string, string>;
	/** Each text field a store indexes by a digest of its value, with the sort column that holds the digest. A text such as a line
	 *  can be longer than an index entry holds, so a write states its digest, and a filter of the text for equality filters the
	 *  digest. */
	digests?: Readonly<Record<string, string>>;
	/**
	 * Sets of properties whose values two records of the type don't share, such as a status list and a place in it. A store
	 * refuses a write that gives a record the values of a set that another record of the type holds, and names the fields and
	 * values. A record that doesn't state every field of a set doesn't hold a value of it. Absent means the id alone is unique.
	 */
	unique?: readonly (readonly string[])[];
	/**
	 * Whether writing a record of this type emits an observation of the quads it holds. A type whose records are the
	 * record of an event already emitted declares false, because emitting the write would repeat that event to the
	 * reader. A message that actuality logged reaches a reader as the log event. Its record is the durable copy of that
	 * statement and not a second occurrence. Absent means the write is emitted, which a record needs when its write is
	 * the only event that reports it.
	 */
	announceWrites?: boolean;
	/**
	 * Whether the type records actuality itself and not a feature's data. A step path, a log line and an HTTP
	 * exchange are examples. A search for a reader's records doesn't read the type. A conversation's context excludes
	 * its records. A view hides it until a reader shows it. Absent means a feature's data.
	 */
	instrumentation?: boolean;
	/**
	 * Set where the type's records record what actuality did, and not a feature's data: a step's record, a fact it asserts, a
	 * variable it sets, a message it logs and an HTTP exchange observed on the network. Actuality writes them while any step is
	 * in progress, so a step's contract doesn't list a write of them, and the contract check doesn't check one.
	 */
	observesActuality?: true;
	/**
	 * Whether the type's named graph is complete: its records are every record of the type, so the reasoner states them as
	 * one formula and a rule's scoped negation (`log:notIncludes`) over it is a closed check. Absent means the graph is open,
	 * where a claim the records don't prove is unknown.
	 */
	complete?: boolean;
	/**
	 * The fields a store counts an instrumentation type's records by, each day, as it removes the records older than its
	 * retention: the fields the density reads group and filter by, so a rail still marks a day whose records are removed.
	 * Absent means the store counts the records of each day by their type alone.
	 */
	countedBy?: readonly string[];
	/**
	 * The days a store keeps ended records of this type by their `actionStatus` (for example, `completed` for 14 days
	 * and `failed` for 30 days) before archiving and removing them. Absent means the retention ticker removes the type's
	 * ended records only where the type declares `instrumentation`, at the store's retention.
	 */
	retention?: Readonly<Record<string, number>>;
	/**
	 * The fields every record of the type has, by the type's declaration. The stored schema doesn't require them (`openWorld`),
	 * since the open world doesn't read an absent field as false: a record without one is stored, and the check of an assumed
	 * step's writes states each field the record holds proved, and each it doesn't hold unknown.
	 */
	required?: readonly string[];
	/**
	 * The level every record of this type is stored at, or the levels its records are stored at where they differ, such as a
	 * step's record at its caller's ceiling or an email at its folder's configured level. A store refuses a write at a level
	 * the type doesn't declare (`writtenAt`), so a level derived from the declaration is the level the records hold.
	 * Registration refuses a persisted type that doesn't state it.
	 */
	accessLevel: AccessLevel | readonly AccessLevel[];
	/**
	 * Where core holds the records of a type that core writes or derives. A backing store registers each persisted type
	 * that doesn't state `heldBy`. `in-memory store` states that core's in-memory store holds the records. `declarations`
	 * states that core derives the records from the declarations and rejects a write.
	 */
	heldBy?: THeldBy;
	/** The default sort field when a query doesn't specify one. It must be one of this type's sort columns. Declare it for a type whose event or content time differs from its record creation time, such as an email's received time and its import time. Queries sort by generatedAtTime where a type doesn't declare it. */
	defaultSort?: string;
	/**
	 * The property or edge that titles records of this type. It is the vocabulary's labelling property, as foaf:name or
	 * dcterms:title labels its own type. Declare it for a type that titles itself through a term of its own vocabulary and
	 * not through the cross-domain rdfs:label, as:name or content that `DISPLAY_LABEL_SHARED` (hypermedia.ts) resolves.
	 * An oa:TextQuoteSelector is the passage it quotes (oa:exact) and doesn't have a name.
	 *
	 * A property titles the record by its value, and a list by its members. An edge titles the record by the title of its
	 * target record. A record that stands for another is titled this way: an oa:SpecificResource by the passage its
	 * selector locates, and a verdict by the record it checked. A record titled through a second record that is titled
	 * through a third takes the third record's title. An explicit rdfs:label on an individual takes precedence. This field
	 * sets the type's title and doesn't replace a label a reader gave.
	 */
	displayLabel?: string;
	/**
	 * The calls each record of this type offers, keyed by the rel that names each call. Each call states the step's
	 * method, the parameter that takes the record and what the call does. The store attaches each call as a link to every
	 * record it reads. A reader follows the link as it follows the record's `self`, and a view offers the link by its
	 * summary.
	 */
	links?: Record<string, TOfferedCall>;
	/**
	 * How an edit of a record of this type is kept: a store stamps `updated` (`as:updated`) on each write that changes a record it
	 * holds, so a reader reads that the record was edited, and where the revisions are kept, it writes the earlier state of each part
	 * the write changes as a `Revision` in the same unit. A type that states it declares `updated` in its schema. Absent means a
	 * write replaces what the store holds without a stamp.
	 */
	edits?: { revisions: TEditRevisions };
	/** The content field whose text names each record, which a write states as the record's `name`, so an edit of the text renames
	 *  the record. */
	nameFrom?: string;
	/** How the index shows the type's records: the layout it opens in, the edges that thread a record under another of its type,
	 *  how much of a record's body a card shows, and the fields a card's header takes. Absent means the index opens on a table and
	 *  threads by the type's own reply edges. */
	index?: TIndexView;
	/** The records of other types whose edges reach a record of the type, which a card counts beside the record. The index counts
	 *  the replies of a type that threads (`threadEdgesOf`) where a tally doesn't count them. */
	incomingTallies?: TIncomingTally[];
};

/** The layouts in which the index shows a type's records: rows of fields, a card for each record, or the cards threaded under the
 *  records to which they reply. */
export const INDEX_LAYOUTS = ["table", "cards", "thread"] as const;
export const IndexLayoutSchema = z.enum(INDEX_LAYOUTS);
export type TIndexLayout = z.infer<typeof IndexLayoutSchema>;
/** The layout of a type's index where the type doesn't declare one. */
/** The layouts of the index, by name. */
export const INDEX_LAYOUT = IndexLayoutSchema.enum;
export const DEFAULT_INDEX_LAYOUT: TIndexLayout = INDEX_LAYOUT.table;
/** The most of a record's body a card shows, and the share it shows where the type doesn't state one. */
export const MAX_CARD_PREVIEW_CHARS = 800;
export const DEFAULT_CARD_PREVIEW_CHARS = 400;

/** How the index shows a type's records (`THypermediaTopology.index`): the layout it opens in, the edges that thread a record under
 *  another record of its type, the characters of a body a card shows, and the field each slot of a card's header takes. */
export const IndexViewSchema = z
	.object({
		defaultLayout: IndexLayoutSchema.optional(),
		threadEdges: z.array(z.string().min(1)).min(1).optional(),
		bodyPreviewChars: z.number().int().positive().max(MAX_CARD_PREVIEW_CHARS).optional(),
		cardSlots: z
			.object({ actor: z.string().min(1).optional(), scope: z.string().min(1).optional(), headline: z.string().min(1).optional() })
			.strict()
			.optional(),
	})
	.strict();
export type TIndexView = z.infer<typeof IndexViewSchema>;

/** Who a tally's own record is attributed to: the key the caller proved (`ACTOR_BY_CALLER`), or the actor a stepper's resolver of
 *  that name resolves from the caller (`IStepperConcerns.actorResolvers`). */
export const ACTOR_BY_CALLER = "caller";

/**
 * The records of type `fromLabel` whose `edgeRel` edges reach a record, which a card counts: grouped by the values of
 * `groupByProperty` where it names one, each group up to `MAX_TALLY_BUCKETS`. Where `actorEdgeRel` names the edge that attributes a
 * record to its actor, the tally states the caller's own record, by the actor `actorBy` resolves from the verified caller. `actLink`
 * and `undoLink` name the type's links that add and remove the caller's record: the act's open input takes `actValue`, or the group's
 * value where the tally groups, and the undo's open input takes the caller's own record.
 */
export const IncomingTallySchema = /* @__PURE__ */ z
	.object({
		id: z.string().min(1),
		fromLabel: z.string().min(1),
		edgeRel: z.string().min(1),
		includeSubProperties: z.boolean().optional(),
		groupByProperty: z.string().min(1).optional(),
		actorEdgeRel: z.string().min(1).optional(),
		actorBy: z.string().min(1).optional(),
		label: z.string().min(1),
		glyph: z.string().min(1).max(4).optional(),
		actLink: z.string().min(1).optional(),
		/** The value the act link's open input takes, as a like's kind; a grouped tally's act takes its group's value. */
		actValue: z.string().min(1).optional(),
		undoLink: z.string().min(1).optional(),
	})
	.strict()
	.refine((tally) => tally.actorEdgeRel === undefined || tally.actorBy !== undefined, {
		message: `a tally that names the edge to its records' actor names actorBy: "${ACTOR_BY_CALLER}", or a resolver a stepper registers`,
		path: ["actorBy"],
	})
	.refine((tally) => tally.actorBy === undefined || tally.actorEdgeRel !== undefined, {
		message: "a tally that names actorBy names the edge to its records' actor in actorEdgeRel",
		path: ["actorEdgeRel"],
	})
	.refine((tally) => tally.actLink === undefined || tally.actValue !== undefined || tally.groupByProperty !== undefined, {
		message: "a tally that names actLink states the value its act sends in actValue, or groups by the value its act sends",
		path: ["actValue"],
	});
export type TIncomingTally = z.infer<typeof IncomingTallySchema>;

/** How a type keeps its edits (`THypermediaTopology.edits`): each earlier state kept as a Revision, or replaced. */
export const EDIT_REVISIONS = { kept: "kept", replaced: "replaced" } as const;
export type TEditRevisions = (typeof EDIT_REVISIONS)[keyof typeof EDIT_REVISIONS];

/** Where core holds the records of a type that core writes or derives (`THypermediaTopology.heldBy`). */
export const HELD_BY = { inMemoryStore: "in-memory store", declarations: "declarations" } as const;
export type THeldBy = (typeof HELD_BY)[keyof typeof HELD_BY];

/** The types whose records a write beside a call changes what the call's results read back (`changedBy`). A client that shows those
 *  results reads them again where actuality's stream reports a write of a record of one of the types. Absent means only the call's own
 *  step changes them. */
const ChangedBySchema = z.array(z.string().min(1)).readonly().optional();

/** A call each record of a type offers: the step's method, and the parameter that takes the record by its id or the parameters
 *  whose values the record's fields of the same names hold, what the call does, and the types whose writes change its results. */
/** How a page runs a call a record offers: at once on a press (`direct`), with one field it fills in place (`inline`), or through the
 *  step's form (`form`). A read whose inputs the record fills runs at once without stating it. */
export const CALL_INVOKE = { direct: "direct", inline: "inline", form: "form" } as const;
export const CallInvokeSchema = z.enum([CALL_INVOKE.direct, CALL_INVOKE.inline, CALL_INVOKE.form]);
export type TCallInvoke = z.infer<typeof CallInvokeSchema>;

/** What an offered call states beside its step: how a page runs it, and whether a record's card shows it first. */
const CallPresentationFields = { invoke: CallInvokeSchema.optional(), primary: z.literal(true).optional() };

export const OfferedCallSchema = z.union([
	z.object({ method: z.string(), param: z.string(), summary: z.string(), changedBy: ChangedBySchema, ...CallPresentationFields }).strict(),
	z.object({ method: z.string(), params: z.array(z.string()).readonly(), summary: z.string(), changedBy: ChangedBySchema, ...CallPresentationFields }).strict(),
]);
export type TOfferedCall = z.infer<typeof OfferedCallSchema>;

/** What a stepper adds to a type another package declares (`IStepperConcerns.augment`): the type's links, its tallies, and how its
 *  index shows it. Each is merged into the type's topology as actuality registers its domains. */
export const DomainAugmentationSchema = /* @__PURE__ */ z
	.object({ links: z.record(z.string(), OfferedCallSchema).optional(), incomingTallies: z.array(IncomingTallySchema).optional(), index: IndexViewSchema.optional() })
	.strict();
export type TDomainAugmentation = z.infer<typeof DomainAugmentationSchema>;

/**
 * A lightweight topology for a non-persisted domain whose fields range over registered persisted domains. Step input
 * composite shapes typically use it. It carries only `ranges`. The hypermedia builder skips it, and only the resolver
 * reads it.
 */
type TRangesTopology = {
	ranges: TDomainRanges;
	/** A ranges-only topology doesn't declare `persistedAs`, and the absent key distinguishes it from a hypermedia topology. */
	persistedAs?: never;
};

/**
 * A domain topology is either a full hypermedia topology or a lightweight ranges-only declaration. Partial persisted
 * fields without a persistedAs are invalid, and the type system rejects them.
 */
export type TDomainTopology = THypermediaTopology | TRangesTopology;

/** The field a type's records are sorted by where a query doesn't state one: the field it declares, or the time each was generated. */
export const sortFieldOf = (topology: { defaultSort?: string }): string => topology.defaultSort ?? LinkRelations.GENERATED_AT_TIME.rel;

/** Returns true when a domain's topology states persistedAs. */
export function isPersisted(topology: TDomainTopology | undefined): topology is THypermediaTopology {
	return !!topology && "persistedAs" in topology && typeof topology.persistedAs === "string";
}

/** A stored type and the levels at which it declares its records. `writtenAt` reads it for each write of a record of the type. */
export type TTypeLevels = { type: string; levels: readonly AccessLevel[] };

/** Returns the levels at which a topology declares its records: its one level, or each of its levels. */
export const levelsOf = ({ accessLevel }: Pick<THypermediaTopology, "accessLevel">): readonly AccessLevel[] => (typeof accessLevel === "string" ? [accessLevel] : accessLevel);

/** Returns the broadest of a type's declared levels: the level whose readers see each of the type's records. */
export const broadestOf = (levels: readonly AccessLevel[]): AccessLevel =>
	itemAt(
		ACCESS_BROADEST_FIRST.filter((level) => levels.includes(level)),
		0,
	);

/** Returns a stored type and the levels its topology declares. */
export const typeLevelsOf = (topology: THypermediaTopology): TTypeLevels => ({ type: topology.persistedAs, levels: levelsOf(topology) });

/** Returns the stored type a domain declares and the levels of its records. A name that isn't a persisted type doesn't
 *  declare levels and returns undefined. */
export function declaredLevels(domain: TRegisteredDomain | undefined): TTypeLevels | undefined {
	const topology = domain?.topology;
	return isPersisted(topology) ? typeLevelsOf(topology) : undefined;
}

/** The domain name for type labels. Registered persisted domains populate it. */
export const DOMAIN_PERSISTED_TYPE = "persisted-type";

// ============================================================================
// Domain registration shape
// ============================================================================

/** Where a value is coerced: the seqPath of the step it fills, the path of the feature that states it, and the steppers. A
 *  call from a transport doesn't have a feature, so its path is undefined. */
export type TCoercionSite = { seqPath: import("./protocol.js").TSeqPath; path: string | undefined; steppers: import("../steps/domains/stepper.js").AStepper[] };

/** Parses a step value, or another proto, into the domain's native representation. A domain whose value depends on the
 *  step it fills, as `statement`'s does, reads the site. */
type TDomainCoercer = (proto: import("./protocol.js").TStepValue, site?: TCoercionSite) => import("./protocol.js").TStepValueValue;

/** Comparator between two coerced domain values. */
type TDomainComparator = (value: import("./protocol.js").TStepValueValue, baseline: import("./protocol.js").TStepValueValue) => number;

/** The comparisons an in-place property evaluator takes, named as the comparison steps name them. */
export type TPropertyOperator = "is" | "isLessThan" | "isMoreThan" | "matches" | "contains" | "exists";

/** What evaluating a property in place returned: the verdict, the byte length of the value behind it, and the value itself where
 *  it is small and public, as a count or a state is, so a refused comparison states what it read. */
export type TPropertyVerdict = { matches: boolean; byteLength: number; read?: string };

/** A property of a source domain that a statement reads or checks: a page's text, a file's text. `read` copies the value,
 *  within `maxBytes` bytes; the declarations check refuses a property that omits `maxBytes`. `evaluate` checks a
 *  comparison without copying; a comparison of an operator it doesn't state goes through `read`. */
export type TSourceProperty = {
	/** The value domain of the property: a registered domain key, or one of `string`, `number`, `boolean`, `json`. */
	domain: string;
	/** The schema checking the property value or the arguments of a keyed access, where it isn't just its domain's. */
	schema?: z.ZodType;
	/** Whether the property takes a subkey, as `x.map.key` reads it. */
	keyed?: boolean;
	/** The largest payload a read into Node may copy. */
	maxBytes: number;
	/** Reads the property value of `subject`, the domain's value, within `maxBytes`, refusing where it holds more. */
	read: (subject: unknown, world: TWorld, subpath?: readonly string[]) => Promise<unknown>;
	/** Checks a comparison of the property without copying its value, returning the verdict and the byte length. Returns
	 *  undefined for an operator it doesn't state, so the step reads the value and compares it, within `maxBytes`. */
	evaluate?: (subject: unknown, operator: TPropertyOperator, expected: unknown, world: TWorld, subpath?: readonly string[]) => Promise<TPropertyVerdict | undefined>;
};

export type TDomainDefinition = {
	/** Where `declareDomain` declared the definition, which every copy of it holds. */
	[DECLARED_AT]?: TCallSite;
	selectors: string[];
	schema: z.ZodType;
	/** The readable properties of a source domain, by the name a path into the domain's value takes them. A record type
	 *  doesn't declare these: its fields the store reads directly are its properties. */
	properties?: Record<string, TSourceProperty>;
	coerce?: TDomainCoercer;
	comparator?: TDomainComparator;
	values?: string[];
	/** Whether a word names a member of a domain whose members are the registered entries. The members are too many to
	 *  list in a step's description, so this function checks a bare word and `values` doesn't. */
	names?: (term: string) => boolean;
	/** Whether its value is the term its line writes and not a variable or an environment value the term names. */
	written?: boolean;
	/** Whether a parameter of this domain takes a value of any domain unchanged, as a string, a variable's value and a waypoint's
	 *  argument do, so the value isn't coerced or refused. */
	takesAny?: boolean;
	/** Whether each `{name}` in its written term is given the value `name` resolves to, as a variable's name is. */
	filled?: boolean;
	/** Returns why a term a line writes isn't a value of this domain, with what to write in its place, or undefined where it is
	 *  one. The resolver calls it as a line resolves, so a line that writes a refused term doesn't resolve. */
	refuses?: (term: string, steppers: readonly import("../steps/domains/stepper.js").AStepper[]) => string | undefined;
	/** Returns a term a line writes in the notations a reader checks it by, such as a formal notation and a plain-English
	 *  reading. Validating a line returns each reading, which the step input shows beside the line. */
	reading?: (term: string) => string;
	/** Returns the terms that complete a term a line writes, such as the names that begin with its last word. Validating a
	 *  line whose term this domain refuses returns them, which the step input offers in place of the term. */
	completions?: (term: string) => string[];
	/** Returns what a step's record states in place of a value of this domain. It applies to a value too large to repeat
	 *  in a step's line, events and record, such as a file's bytes. */
	recordedAs?: (value: unknown) => string;
	description: string;
	/** The stepper that registered this domain. registerDomains sets it. */
	stepperName?: string;
	/** The hypermedia topology (label, id, property rels, edges, indexes) or a ranges-only topology. Undefined for a domain that doesn't declare a topology. */
	topology?: TDomainTopology;
	/** UI metadata such as slot, component and JS source. Hypermedia renderers such as the SHU SPA read it. */
	ui?: Record<string, unknown>;
	/** The list its products hold, for a domain whose products hold one, which the list combinators read. */
	list?: TListDeclaration;
	/** The members a quantifier ranges over, for a domain whose members a read returns. */
	members?: TDomainMembers;
};

/**
 * The members of a domain that a read returns, each a list's item: its id, which a quantifier binds to its variable, and its fields,
 * which a statement reads as `variable.field`. `read` returns the members that ended by `endedBy`, the epoch time in milliseconds at
 * which the quantifier's step started, so a step doesn't range over itself, its parts or a later step. A domain that states
 * `indexed` takes the query of a list combinator's filters, order, offset and limit, and its store applies it. A filter or an order
 * of a field it doesn't index is refused. A domain that doesn't state `indexed` returns every member, and each combinator's listing
 * applies to them.
 */
export type TDomainMembers = { indexed?: readonly string[]; read: (world: TWorld, endedBy: number, query: TListQuery) => Promise<TListItem[]> };

/** A domain as registration holds it. Registration supplies a coercer from the schema where the definition doesn't state one. */
/** A domain as actuality registers it: its definition, its coercer, and where `declareDomain` was called for it, which its declaration
 *  links as its source. */
export type TRegisteredDomain = TDomainDefinition & { coerce: TDomainCoercer };

// ============================================================================
// Note schema + domain definition
// ============================================================================

/**
 * A Note is a free-text annotation attached to any Resource. NOTE_LABEL and NOTE_DOMAIN near the top of this
 * file declare its vocabulary consts.
 *
 * The edge predicate expresses the speech act as a discourse rel (a sub-property of inReplyTo), and the node doesn't
 * carry a `discourse` property.
 *
 * `author` identifies who made the note. It is a required URI string such as "user:alice", "stepper:llm" or
 * "llm:gpt-x", so every Note is attributed. Structured-Actor hydration is a query-time projection and isn't stored.
 */
// Persisted schemas don't use strict mode, so they accept extra fields. Callers attach edge-construction rels
// (`discourse`, `inReplyTo`, …) that the store's write partitions into edges and not into the individual's
// properties. Strict mode would reject those fields before the partition runs.
export const NoteSchema = PersistedVertexSchema.extend({
	id: z.string(),
	author: z.string(),
	generatedAtTime: z.string(),
	/** The start of the period the note describes, such as a milestone's week or a summarized span. This subject time
	 *  differs from `generatedAtTime`, which holds the time the record was written. Time-placed views such as gantt read it. */
	startedAtTime: z.string().optional(),
	/** The end of the period the note describes. Time-placed views read a note with both `startedAtTime` and this field
	 *  as an interval. A start without an end reads as an instant milestone. */
	endedAtTime: z.string().optional(),
	seqPath: z.string().optional(),
	body: z.string().optional(),
	/** The lines a conversation's turn stated about the context it sent its model, one to a line: what the response was made from,
	 *  which a reader reads beside it. A response a turn wrote states them, and another note leaves them out. */
	sentContext: z.string().optional(),
	/** When the note's text was last edited, which a store stamps on an edit. Absent means the note holds its first text. */
	updated: z.string().optional(),
	/** A short display name: the note's own text, truncated. The body is partitioned into a Body sub-resource, so a
	 *  Note node without `name` is titled by its id. `name` lets a graph view show the note's text. */
	name: z.string().optional(),
	/** The handles the note states that its source records don't hold, such as records a model response names that the
	 *  model wasn't sent. A reader of the note treats those records as the note's own and not as records the graph holds. */
	unverified: z.array(z.string()).optional(),
});

/** A Note, as its schema reads it. */
export type TNote = z.output<typeof NoteSchema>;

/** A Note as a store reads it. */
export const NoteRecord = { label: NOTE_LABEL, schema: NoteSchema } satisfies TRecordType<z.ZodType>;

/** A registered route as a graph vertex. The web server persists it at mount. Observed requests target it, and the
 *  principal that serves it publishes it. */
export const ENDPOINT_LABEL = "Endpoint";
/** The endpoint classes: a page route of this site, a service route of the app (/rpc, /sse), or another host. */
export const ENDPOINT_CLASS = { route: "route", service: "service", external: "external" } as const;
/** The type of every observed HTTP request and the only network-interaction record. Its `performedBy` and `target`
 *  edges make it a message in the polymorphic view's sequence view. */
export const HTTP_REQUEST_LABEL = "HttpRequest";
/** The blip each observed HTTP request records, a read included, which a check that counts a page's requests watches. */
export const HTTP_REQUEST_BLIP = "haibun.http.request";
/** The requesting party: the browser / user agent. A singleton lifeline with id `client`. */
export const HTTP_CLIENT_LABEL = "HttpClient";
/** A serving party: the site itself or an external server. Each host has one node that carries `requestCount`.
 *  `requestCount` counts the requests that reached the host. It is a rollup of the host's HttpRequests and isn't
 *  tracked separately. */
export const HTTP_HOST_LABEL = "HttpHost";

export const PRINCIPAL_LABEL = "Principal";
/** The domain selector. It differs from the runtime "principal" key (see lib/principal.ts) to avoid a collision. */
export const PRINCIPAL_DOMAIN = "principal-individual";

/** The field of a Note that holds its text, which its Body holds and which names it. */
export const NOTE_TEXT_FIELD = "body";
/** The Note's field that names its author (`as:attributedTo`). */
export const NOTE_AUTHOR_FIELD = "author";

/** The Note's topology. It uses existing LinkRelations for every property and doesn't introduce rels. A Note's `body` field
 *  is its Body's text, and its keys derive its id. */
/** The column type of a text field that a read sorts and compares. */
export const TEXT_COLUMN = "TEXT";

export const NOTE_TOPOLOGY: THypermediaTopology = {
	persistedAs: NOTE_LABEL,
	// A note is an ActivityStreams Note, which a federated message is, so a Note another server sends reads as a Note.
	type: AS_NOTE,
	// A note is written at its author's read ceiling, or at the level it states, which can be any level.
	accessLevel: ACCESS_BROADEST_FIRST,
	// A Note carries oa:hasBody and oa:hasTarget in the W3C Web Annotation shape. The class relationship is an
	// RDFS axiom and doesn't make @type multi-valued. A comment is a PROV entity, so PROV-O's disjointness of entities and
	// activities applies to it.
	subClassOf: [OA_ANNOTATION, PROV_ENTITY],
	id: "id",
	// A note that carries a record, as a measure carries its observation, is the one note that carries it. Another note is
	// the one its author wrote with its text in the step that wrote it.
	keys: [{ address: [LinkRelations.ATTACHMENT.rel] }, { address: [LinkRelations.WAS_GENERATED_BY.rel, NOTE_AUTHOR_FIELD, "body"] }],
	properties: {
		id: LinkRelations.IDENTIFIER.rel,
		name: LinkRelations.NAME.rel,
		[NOTE_AUTHOR_FIELD]: LinkRelations.ATTRIBUTED_TO.rel,
		startedAtTime: LinkRelations.STARTED_AT_TIME.rel,
		endedAtTime: LinkRelations.ENDED_AT_TIME.rel,
		seqPath: LinkRelations.SEQ_PATH.rel,
		body: { rel: LinkRelations.CONTENT.rel, mediaType: MEDIA_TYPE.markdown },
		sentContext: { rel: LinkRelations.CONTENT.rel, mediaType: MEDIA_TYPE.plain },
		updated: LinkRelations.UPDATED.rel,
		unverified: LinkRelations.TAG.rel,
		// The Note another server sent that this note copies, by its ActivityPub id, which a read of a group's Notes compares.
		sameAs: LinkRelations.SAME_AS.rel,
		// The conversation a note is part of, by the id of its first question. A read of a conversation filters
		// comments by this field.
		[LinkRelations.CONTEXT.rel]: LinkRelations.CONTEXT.rel,
	},
	edges: {
		[HAS_BODY_EDGE]: OWNED_BODY,
		// The author as a navigable edge to that agent. A note links to the person, service or model that wrote it
		// and doesn't only name it in a string. The edge reaches any type, since an author is a Principal or a model's
		// record that responds, as the addressee is. The property with the same rel remains because author is a sort
		// and filter column. The store may not hold the author's record, as an external principal's isn't written.
		[LinkRelations.ATTRIBUTED_TO.rel]: { rel: LinkRelations.ATTRIBUTED_TO.rel, range: RESOURCE_LABEL, reference: true },
		// The note's subject: any Resource, such as an entity or another Note in a thread.
		[LinkRelations.TARGET.rel]: { rel: LinkRelations.TARGET.rel, range: RESOURCE_LABEL },
		// The note's addressee (as:to, the rel an email's recipients carry). A question addresses the agent expected
		// to respond. A response addresses the person who asked. A decision addresses the party that requested it. This
		// edge and attributedTo let a view read a discourse as messages between agents. oa:hasTarget holds the
		// comment's subject.
		// The store may not hold the addressee's record, as an external principal's isn't written.
		[LinkRelations.ADDRESSED_TO.rel]: { rel: LinkRelations.ADDRESSED_TO.rel, range: RESOURCE_LABEL, reference: true },
		// The group a note is posted in (as:audience), as FEP-1b12 states it of a group's Note. The store may not hold the group's
		// record, as a remote group's isn't written before its Notes.
		[LinkRelations.AUDIENCE.rel]: { rel: LinkRelations.AUDIENCE.rel, range: RESOURCE_LABEL, reference: true },
		// The record the note carries: a change request carries the proposal it requests, and a measure carries its
		// observation. The edge is declared so a view can follow it to the carried record. It is a reference, since a key reads
		// it, and an import writes a note with its key before the record it carries.
		[LinkRelations.ATTACHMENT.rel]: { rel: LinkRelations.ATTACHMENT.rel, range: RESOURCE_LABEL, reference: true },
		// A linking annotation's cross-reference: the note points at another SpecificResource (a section) in the source.
		[LinkRelations.LINKS_TO.rel]: { rel: LinkRelations.LINKS_TO.rel, range: SPECIFIC_RESOURCE_LABEL },
		// A reply reaches the record it replies to: a Note of its thread, or the record that starts the thread. The store may
		// not hold it, as a turn whose model failed doesn't write its response, and a reply to that turn holds its thread.
		...Object.fromEntries(DISCOURSE_RELS.map((r) => [r, { rel: r, subPropertyOf: LinkRelations.IN_REPLY_TO.rel, range: RESOURCE_LABEL, reference: true }])),
	},
	// A read of a group's Notes compares the Note another server sent, which a copy names by sameAs.
	sortColumns: { author: TEXT_COLUMN, seqPath: TEXT_COLUMN, sameAs: TEXT_COLUMN },
	// A note shows that it was edited, and its earlier text isn't kept.
	edits: { revisions: EDIT_REVISIONS.replaced },
	nameFrom: NOTE_TEXT_FIELD,
};

/** The Note domain definition. Register it in a stepper's `getConcerns().domains` to expose Note as a graph node. */
export const noteDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [NOTE_DOMAIN],
	schema: NoteSchema,
	description: "A note about another record. It links to its subject and to any replies, so a conversation stays attached to its subject.",
	topology: NOTE_TOPOLOGY,
});

// ============================================================================
// Principal schema
// ============================================================================

/**
 * A Principal is a standards-based identity in the graph (W3C DID and the Security `sec:` vocabulary). The acting
 * identity is a DID string, such as a Note's `author` or an artifact's creator. A Principal node is its persisted
 * public descriptor. A principal's permissions aren't a property of it. The delegations that name it as controller
 * grant them, and a consumer records those delegations as its own capabilities.
 *
 * Note→Principal authorship uses a shared DID: `Note.author` (a string) equals `Principal.id`, and
 * a read of the Principal named `note.author` returns it. The Note topology also declares an attributedTo edge to
 * the Principal.
 *
 * Only public material persists, and the schema doesn't have a private-key field.
 */

export const PrincipalSchema = PersistedVertexSchema.extend({
	id: z.string(),
	/** as:name: an optional human-readable name for this Principal, which a DID doesn't carry. It titles a party by a readable name instead of its DID and resolves as the display headline after rdfs:label. The field is `name` and not `label` because `label` is a reserved column name in a graph store, and `name` is a queryable column. */
	name: z.string().optional(),
	controller: z.string().optional(),
	publicKey: z.string().optional(),
	generatedAtTime: z.string(),
});

export type TPrincipal = z.infer<typeof PrincipalSchema>;
/** A Principal record as a typed read reads it: its type, and the schema its domain registers. */
export const PrincipalRecord = { label: PRINCIPAL_LABEL, schema: PrincipalSchema } satisfies TRecordType<z.ZodType>;

/** A principal as a row reads it: its DID, and the key it signs with where it declares one. */
export type TPrincipalRow = { id: string; publicKey?: string };

/** Returns a principal record's row. Throws for a record that isn't a principal's. */
export function principalRow(record: Record<string, unknown>): TPrincipalRow {
	const { id, publicKey } = PrincipalSchema.parse(record);
	return publicKey === undefined ? { id } : { id, publicKey };
}

/** The address of the principal `id` names, which a reference opens. */
export const principalAddress = (id: string): { persistedAs: string; id: string } => ({ persistedAs: PRINCIPAL_LABEL, id });

/** The graph query of the principals actuality holds. */
export const principalsQuery = (): { label: string } => ({ label: PRINCIPAL_LABEL });

// ============================================================================
// Body schema
// ============================================================================

/** One form of a Body's text other than the form its `content` holds: its media type and its text. */
export const RepresentationSchema = z.object({ mediaType: z.string(), content: z.string() });
export type TRepresentation = z.infer<typeof RepresentationSchema>;

/** The field of a Body that states the digest of its forms. */
export const BODY_DIGEST = "digest";

/** The field of an anchor that states the digest of its source's Bodies, as its writer read them. */
export const SOURCE_DIGEST = LinkRelations.SOURCE_DIGEST.rel;

/**
 * A Body holds opaque content with a declared media type. Any resource links it through `hasBody`. The format is data
 * on the Body and not metadata on the parent resource's topology, so JSON-LD round-trips and graph queries read
 * mediaType as a triple.
 *
 * A Body's `content` is its text in `mediaType`: the form a reader reads first. `representations`
 * holds each other form of the same text, such as the HTML part of an email whose text is the markdown converted from it.
 * A search indexes the text of every form, and a reader that forwards the text sends its maximal text (`body-text.ts`).
 * A Body without `representations` holds one form. The Body schema has the same constraint as Note: parent nodes supply
 * content fields that the partition step extracts before persistence.
 */
export const BodySchema = PersistedVertexSchema.extend({
	id: z.string(),
	content: z.string(),
	mediaType: z.string(),
	generatedAtTime: z.string(),
	representations: z.array(RepresentationSchema).optional(),
	[BODY_DIGEST]: z.string().describe("The SHA-256 of the Body's forms, which the write that states them stamps."),
});

// ============================================================================
// Web Annotation target schemas (W3C Web Annotation Data Model)
// ============================================================================

/**
 * A passage located by quoting it, with a Web Annotation TextQuoteSelector's fields. The text around it optionally
 * disambiguates it. The schema declares the three fields once because a link parse, a step's validation, a persisted
 * selector and the SPA all read them. Separate copies in each place would diverge one field at a time.
 */
export const QuoteAnchorSchema = z.object({
	exact: z.string().describe("The verbatim passage the anchor quotes."),
	prefix: z.string().optional().describe("Verbatim text immediately before the passage, disambiguating a repeated quote."),
	suffix: z.string().optional().describe("Verbatim text immediately after the passage, disambiguating a repeated quote."),
});
export type TQuoteAnchor = z.infer<typeof QuoteAnchorSchema>;

/** A record that links to a passage of another record, as the annotations read returns it: the record as read, its type, the
 *  relation its type declares that reaches the passage, and the passage. A record of a type that states its text in a Body, such as a
 *  Note, adds that text, and a record that links other passages (`linksTo`) adds their quotes. */
const AnnotationViewSchema = z.object({
	type: z.string(),
	id: z.string(),
	rel: z.string(),
	record: z.record(z.string(), z.unknown()),
	body: z.string().optional(),
	...QuoteAnchorSchema.shape,
	specificResourceId: z.string(),
	/** The Body the passage quotes, and the digest of the Body as the passage quoted it, which a view compares with the Body's
	 *  digest: an annotation whose Body changed after it quoted the Body is stale. */
	source: z.string(),
	[SOURCE_DIGEST]: z.string(),
	links: z.array(QuoteAnchorSchema).optional(),
});
export type TAnnotationView = z.infer<typeof AnnotationViewSchema>;

/** The fields of a Note's annotation view besides the Note and the relation: the passage it quotes, its Body, and what else it
 *  holds. */
type TNoteAnnotationFields = Omit<TAnnotationView, "type" | "id" | "rel" | "record"> & Partial<Pick<TAnnotationView, "record">>;

/** Returns a Note's annotation view, the Note `id` targeting the passage the fields state, as a page that holds a Note's quads or
 *  writes one builds it. */
export const noteAnnotation = (id: string, fields: TNoteAnnotationFields): TAnnotationView => ({ type: NOTE_LABEL, id, rel: LinkRelations.TARGET.rel, record: {}, ...fields });

/** Returns the key of an annotation: its record, the relation and the passage, since one record can link to several passages, and to
 *  one passage by several relations. */
export const annotationKey = ({ type, id, rel, specificResourceId }: Pick<TAnnotationView, "type" | "id" | "rel" | "specificResourceId">): string =>
	JSON.stringify([type, id, rel, specificResourceId]);

/** The author an annotation's record names, where it names one, as a Note does. */
export const annotationAuthor = ({ record }: Pick<TAnnotationView, "record">): string | undefined => {
	const author = record[NOTE_AUTHOR_FIELD];
	return typeof author === "string" ? author : undefined;
};

/** One kind of annotation a record holds: the type of the records that link to its passages, the relation, and how many there are,
 *  which a view offers as the kinds it shows. */
const AnnotationKindSchema = z.object({ type: z.string(), rel: z.string(), total: z.number().int().nonnegative() });

/** The records that link to the passages of a record, how many there are, and each kind among them. */
export const AnnotationListSchema = z.object({ annotations: z.array(AnnotationViewSchema), total: z.number(), kinds: z.array(AnnotationKindSchema) });
export type TAnnotationList = z.infer<typeof AnnotationListSchema>;

/** Returns the list of annotations with their count and each kind among them, a type and its relation, in the order each first
 *  appears. */
export function annotationListOf(annotations: TAnnotationView[]): TAnnotationList {
	const kinds = [...Map.groupBy(annotations, ({ type, rel }) => `${type}\u0000${rel}`).values()].map((ofKind) => {
		const { type, rel } = itemAt(ofKind, 0);
		return { type, rel, total: ofKind.length };
	});
	return { annotations, total: annotations.length, kinds };
}

/** A part of a record: a passage it quotes, or a fragment of its media. */
export const PartSchema = z.union([FragmentSchema, QuoteAnchorSchema]);
export type TPart = z.infer<typeof PartSchema>;

export const TextQuoteSelectorSchema = QuoteAnchorSchema.extend({ ...PersistedVertexSchema.shape, id: z.string(), generatedAtTime: z.string() });

/** A TextQuoteSelector as a store reads it: the passage an anchor quotes. */
export const TextQuoteSelectorRecord = { label: TEXT_QUOTE_SELECTOR_LABEL, schema: TextQuoteSelectorSchema } satisfies TRecordType<z.ZodType>;

export const FragmentSelectorSchema = FragmentSchema.extend({ ...PersistedVertexSchema.shape, id: z.string(), generatedAtTime: z.string() });

/**
 * A SpecificResource is the part of a document an annotation describes (W3C Web Annotation "Specific Resource").
 * oa:hasSource names the whole document and oa:hasSelector names the segment. An annotating Note's oa:hasTarget
 * points at it instead of at the whole document. The document isn't edited, annotations attach from outside, and a view
 * resolves the selector against the document's content when it renders.
 *
 * The model defines it as a proxy for a passage that is serialized inline and never dereferenced, and it doesn't give
 * oa:SpecificResource a title property. Its subject id is a storage artifact and not an identity. It is titled through
 * oa:hasSelector by the passage its selector locates (see `displayLabel` below) unless it carries an rdfs:label.
 */

export const SpecificResourceSchema = PersistedVertexSchema.extend({
	id: z.string(),
	generatedAtTime: z.string(),
	/** `rdfs:label`: the name a reader gave this passage where it was referenced. The W3C model doesn't give a
	 *  SpecificResource a title of its own. Without a label it reads as the bare text it quotes, such as a clause number or
	 *  a fragment, which doesn't state the reason for the citation. RDFS's labelling property is the standard place for that text. */
	label: z.string().optional(),
	[SOURCE_DIGEST]: z.string().describe("The digest of the source's Bodies as the anchor's writer read them, which a store compares with the Bodies it holds."),
});

/** A SpecificResource as a store reads it: the anchor of a passage in a source. */
export const SpecificResourceRecord = { label: SPECIFIC_RESOURCE_LABEL, schema: SpecificResourceSchema } satisfies TRecordType<z.ZodType>;

// ============================================================================
// Reading: the record of one reading of a text
// ============================================================================

/** One reading: what it read, when, in which step, and the statements it made. */
export const ReadingSchema = PersistedVertexSchema.extend({
	id: z.string(),
	generatedAtTime: z.string(),
	seqPath: z.string().optional(),
	/** Each statement this reading asserted. A later reading retracts these statements. See `TStatedRecord`. */
	stated: z.array(z.string()),
});
export type TReading = z.infer<typeof ReadingSchema>;

export const RevisionSchema = PersistedVertexSchema.extend({
	id: z.string(),
	generatedAtTime: z.string(),
	/** The part's fields as the store held them before the edit, as JSON. */
	fields: z.string(),
});
export type TRevision = z.infer<typeof RevisionSchema>;

// ============================================================================
// Scene: a named view, saved and applied
// ============================================================================

/**
 * A Scene is a named record of a view's setup, so a way of looking at the graph can be saved, named, linked and
 * restored. It holds the durable options that the view persists across reloads, keyed by the element that owns them.
 * The options are opaque here. Only the view holds its own schema, and the view validates the options when the scene is
 * applied.
 *
 * A scene is an ordinary individual, so `#Scene:name` is a reference like any other. A document can link a requirement
 * to the scene that shows it.
 */
export const SCENE_LABEL = "Scene";

export const ANNOTATION_NOTE_DOMAIN = "annotation-note";

// ============================================================================
// Discourse write helpers, note and annotation acts over a quad store
// ============================================================================

/** The store surface the discourse write helpers call: the writes and the removal of units, and the read of quads. Every
 *  member is an `IQuadStore` member, so every consumer store implements it. */
export type TDiscourseStore = Pick<IQuadStore, "create" | "merge" | "writeMany" | "remove" | "query">;

/** The store a passage is anchored through, which merges its records. */
type TAnchorStore = Pick<TDiscourseStore, "merge">;

/** The Body whose text an anchor quotes, with the digest of its forms as the anchor's writer read them. */
export type TAnchorSource = { readonly id: string; readonly digest: string };

/** A Body a writer quotes, with the text of each of its forms: its text first, then each representation. */
export type TQuotedBody = TAnchorSource & { readonly forms: readonly string[] };

/** The maximum length of a name read from a text. The name is the text on one line, truncated, so a graph view titles the record by
 *  its text and not its id. */
const TEXT_NAME_MAX = 60;
/** The name a text gives the record it is the text of (`THypermediaTopology.nameFrom`): the text on one line, truncated. */
export function textName(text: string): string {
	const oneLine = text.replace(/\s+/g, " ").trim();
	return oneLine.length > TEXT_NAME_MAX ? `${oneLine.slice(0, TEXT_NAME_MAX - 1)}…` : oneLine;
}

/** Returns the selector record that locates a part and the text the part reads as. A quoted passage gets a
 *  TextQuoteSelector and a media fragment gets a FragmentSelector. */
const selectorOf = (part: TPart): { label: string; fields: Record<string, string>; reads: string } =>
	isFragment(part)
		? { label: FRAGMENT_SELECTOR_LABEL, fields: { conformsTo: part.conformsTo, value: part.value }, reads: part.value }
		: {
				label: TEXT_QUOTE_SELECTOR_LABEL,
				fields: { exact: part.exact, ...(part.prefix !== undefined ? { prefix: part.prefix } : {}), ...(part.suffix !== undefined ? { suffix: part.suffix } : {}) },
				reads: part.exact,
			};

/** Anchors a part inside `source`, the Body whose text the part quotes, in one unit: a SpecificResource that names the Body and the
 *  digest of its forms as the writer read them, and owns the selector that locates the part. The store refuses an anchor whose
 *  digest differs from the Body it holds. A quote's optional prefix and suffix let a short or repeated quote resolve
 *  to one occurrence. Returns the ids it wrote and the selector's type. A Note's oa:hasTarget (anchor) or oa:hasBody linksTo
 *  (cross-reference) points at the SpecificResource. The selector id lets a caller that owns the anchor retract the pair. `label`
 *  is the name a reader gave this part where it was referenced, so it reads as more than its selector, and `generatedBy` names the
 *  record that generated the anchor, such as the reading of a text. Both ids are content addresses of what the anchor states, its source's
 *  digest among it, so anchoring the same part of the same text again writes the same records, and anchoring it after an edit of
 *  the source writes a new anchor beside the stale one. */
export async function anchorPart(
	store: TAnchorStore,
	source: TAnchorSource,
	part: TPart,
	stated?: { label?: string; generatedBy?: TRecordName },
): Promise<{ specificResourceId: string; selectorId: string; selectorLabel: string }> {
	const selector = selectorOf(part);
	// An anchor reads as the part it represents. Its id is a content address. Resolving the title through its selector is a hop through
	// a second proxy, and that hop ends at the id. A node without a label reads as that string.
	const anchor = {
		label: stated?.label ?? selector.reads,
		[LinkRelations.HAS_SOURCE.rel]: referenceTo(BODY_LABEL, source.id),
		[SOURCE_DIGEST]: source.digest,
		...(stated?.generatedBy === undefined ? {} : { [LinkRelations.WAS_GENERATED_BY.rel]: referenceTo(stated.generatedBy.label, stated.generatedBy.id) }),
	};
	const specificResourceId = contentAddress(SPECIFIC_RESOURCE_LABEL, [anchor, selector.label, selector.fields]);
	const selectorId = contentAddress(selector.label, [specificResourceId, selector.fields]);
	await store.merge({
		"@type": SPECIFIC_RESOURCE_LABEL,
		id: specificResourceId,
		...anchor,
		[LinkRelations.HAS_SELECTOR.rel]: { "@type": selector.label, id: selectorId, ...selector.fields },
	});
	return { specificResourceId, selectorId, selectorLabel: selector.label };
}

/** The edge from a record to each passage of its source that quotes one of its values. */
export const EVIDENCE_EDGE = { rel: LinkRelations.CITES_AS_EVIDENCE.rel, range: SPECIFIC_RESOURCE_LABEL };

/** Anchors each passage of the Body `body` that quotes one of `values`, and returns the edge from a record to those passages, which
 *  it cites as evidence. A value is located in the Body's text, or else in the first of its representations that quotes it, and
 *  each of its occurrences there is anchored, up to `PASSAGES_OF_A_VALUE`, since a writer that quotes a value doesn't state which
 *  occurrence it read. Each anchor
 *  states what is around the passage, up to its length, so it resolves to its one occurrence, and names the step in progress as
 *  what generated it, the store's own provenance stamp, so each extracted passage names the call that extracted it. A value the
 *  Body doesn't quote isn't anchored. */
export async function quotedEvidence(store: TAnchorStore, body: TQuotedBody, values: readonly (string | undefined)[]) {
	const parts = values.flatMap((exact) => {
		const form = exact === undefined || exact === "" ? undefined : body.forms.find((text) => text.includes(exact));
		return exact === undefined || form === undefined ? [] : apart(quoteOccurrences(form, exact), PASSAGES_OF_A_VALUE).map((at) => ({ exact, ...surround(form, at) }));
	});
	const passages = await Promise.all(parts.map(async (part) => (await anchorPart(store, body, part)).specificResourceId));
	return passages.length === 0 ? {} : { [EVIDENCE_EDGE.rel]: passages.map((id) => referenceTo(SPECIFIC_RESOURCE_LABEL, id)) };
}

/** The most passages a value's evidence anchors, so a short value a text repeats, which a sender or a model chose, anchors as many
 *  passages as a reader reads rather than one for each repetition. */
const PASSAGES_OF_A_VALUE = 8;

/** Returns the first `limit` of `occurrences`, each after the one before it ends. */
function apart(occurrences: readonly TTextRange[], limit: number): TTextRange[] {
	const kept: TTextRange[] = [];
	for (const at of occurrences) {
		if (kept.length === limit) break;
		if (kept.length === 0 || at.start >= itemAt(kept, kept.length - 1).end) kept.push(at);
	}
	return kept;
}

/** The text around a located passage, up to this length on each side, as the selector's prefix and suffix. */
const AROUND_LENGTH = 32;
const surround = (text: string, at: { start: number; end: number }): { prefix?: string; suffix?: string } => ({
	...(at.start > 0 ? { prefix: text.slice(Math.max(0, at.start - AROUND_LENGTH), at.start) } : {}),
	...(at.end < text.length ? { suffix: text.slice(at.end, at.end + AROUND_LENGTH) } : {}),
});

/** Rels that ground a Note in its subject: an oa:hasTarget subject or an attachment. Reply-family rels also ground
 *  it. They are inReplyTo and its sub-properties, such as narrate, and isReplyEdge checks them. */
const GROUNDING_RELS = new Set<string>([LinkRelations.TARGET.rel, LinkRelations.ATTACHMENT.rel]);

/** Throws unless a Note references its subject through an oa:hasTarget subject, an attachment, or the note it
 *  replies to in a thread. The note's edges are read from the Note type alone, so the read doesn't look for it in
 *  every type. A conversation root without a subject is a general question and its own origin, so callers
 *  skip the check there. */
export async function assertNoteGrounded(store: TDiscourseStore, noteId: string): Promise<void> {
	const quads = await store.query({ subject: noteId, namedGraph: NOTE_LABEL });
	const grounded = quads.some((q) => GROUNDING_RELS.has(q.predicate) || isReplyEdge(q.predicate));
	if (!grounded) throw new Error(`Note "${noteId}" is not grounded: every note must reference its subject through hasTarget, attachment or a reply edge.`);
}

/** Walks reply-family edges upward from an individual to its conversation root, so a note groups under the same root
 *  as its subject. Stops at the first individual without a reply parent, so a top-level subject is its own root. */
export async function conversationRoot(store: TDiscourseStore, id: string): Promise<string> {
	let root = id;
	for (let depth = 0; depth < 100; depth++) {
		const quads = await store.query({ subject: root });
		const parent = quads.find((q) => isReplyEdge(q.predicate));
		if (!parent) break;
		const parentId = String(parent.object);
		if (!parentId || parentId === root) break;
		root = parentId;
	}
	return root;
}

// ============================================================================
// Typed-link derivation: turning a text's links into facts
// ============================================================================

/** One record per statement a reading made: an edge it stated or an individual it wrote. A later reading of the same
 *  source reads these records back to undo the reading, and a lookup reads them to find the reading that stated an edge. */
export const StatedRecordSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("edge"), s: z.string(), sLabel: z.string(), rel: z.string(), o: z.string(), oLabel: z.string() }),
	z.object({ kind: z.literal("individual"), label: z.string(), id: z.string() }),
]);
export type TStatedRecord = z.infer<typeof StatedRecordSchema>;

// ============================================================================
// Property definitions, runtime projection of LinkRelations
// ============================================================================

/**
 * The runtime shape of a rel definition. `LinkRelations` is the declaration and this is its serialised projection. The
 * server sends it to the SPA, so renderers read label, icon, presentation and RDFS ancestry without bundling the const.
 * The graph doesn't store a copy that could diverge.
 */
type TPropertyDefinition = {
	id: string;
	iri: string;
	range: TRelRange;
	label?: string;
	icon?: string;
	/** One or more parent rels (rdfs:subPropertyOf). A rel may declare several upper concepts as parents. */
	subPropertyOf?: string | string[];
	presentation?: TRelPresentation;
	/** The actor-edge ordering weight, where the highest takes precedence. See TEdgeDef.rolePriority. */
	rolePriority?: number;
};

/**
 * Projects the `LinkRelations` const to a flat list of property definitions. Every call returns the same data. The
 * server's site-metadata builder reads it and sends it to the SPA's rels cache. The TS const is the declaration, and
 * this is its only runtime form.
 */
export function getPropertyDefinitions(): TPropertyDefinition[] {
	return Object.values(LinkRelations).map((entry) => {
		const record: TPropertyDefinition = { id: entry.rel, iri: entry.uri, range: entry.range };
		const extras = entry as { label?: string; icon?: string; subPropertyOf?: string | string[]; presentation?: TRelPresentation; rolePriority?: number };
		if (extras.label !== undefined) record.label = extras.label;
		if (extras.icon !== undefined) record.icon = extras.icon;
		if (extras.subPropertyOf !== undefined) record.subPropertyOf = extras.subPropertyOf;
		if (extras.presentation !== undefined) record.presentation = extras.presentation;
		if (extras.rolePriority !== undefined) record.rolePriority = extras.rolePriority;
		return record;
	});
}
