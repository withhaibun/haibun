/**
 * The link relations of graph resources (ActivityStreams, JSON-LD and the standard vocabularies), the edge predicates that resolve
 * to them, and the RDFS ancestry walks over their `subPropertyOf` declarations. `getPropertyDefinitions` projects the relations to
 * the runtime form a client reads.
 */
import {
	comparableIri,
	GEO_LAT,
	GEO_LONG,
	NAMESPACE,
	SPATIAL_PREDICATE_TERMS,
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
	DC_SOURCE,
	DCTERMS_CONFORMS_TO,
	hbnTerm,
	DCTERMS_IDENTIFIER,
	DCTERMS_REFERENCES,
	DCTERMS_REPLACES,
	DCTERMS_IS_VERSION_OF,
	DCTERMS_REQUIRES,
	TIME_INTERVAL_AFTER,
	EARL_OUTCOME_PROPERTY,
	OA_EXACT,
	OA_HAS_BODY,
	OA_MOTIVATED_BY,
	PROV_INVALIDATED_AT_TIME,
	SKOS_BROADER,
	SKOS_EXACT_MATCH,
	SKOS_PREF_LABEL,
	OA_HAS_SELECTOR,
	OA_HAS_SOURCE,
	OA_HAS_TARGET,
	OA_PREFIX,
	OA_SUFFIX,
	OWL_DISJOINT_WITH,
	PROV_ACTED_ON_BEHALF_OF,
	PROV_ENDED_AT_TIME,
	PROV_HAD_PLAN,
	PROV_GENERATED,
	PROV_GENERATED_AT_TIME,
	PROV_INVALIDATED,
	PROV_STARTED_AT_TIME,
	PROV_USED,
	PROV_WAS_ASSOCIATED_WITH,
	PROV_WAS_ATTRIBUTED_TO,
	PROV_WAS_DERIVED_FROM,
	PROV_WAS_ENDED_BY,
	PROV_QUALIFIED_INFLUENCE,
	PROV_WAS_GENERATED_BY,
	PROV_WAS_INFLUENCED_BY,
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
	SCHEMA_AGENT,
	SCHEMA_ALTERNATE_NAME,
	SCHEMA_AUTHOR,
	SCHEMA_DOMAIN_INCLUDES,
	SCHEMA_DURATION,
	SCHEMA_VALID_FOR,
	SCHEMA_ERROR,
	SCHEMA_AUDIO,
	SCHEMA_IMAGE,
	SCHEMA_IS_PART_OF,
	SCHEMA_IS_RELATED_TO,
	SCHEMA_MENTIONS,
	SCHEMA_INSTRUMENT,
	SCHEMA_OBJECT,
	SCHEMA_RANGE_INCLUDES,
	SCHEMA_REPLACEE,
	SCHEMA_RESULT,
	SCHEMA_SAME_AS,
	SCHEMA_SHA256,
	SCHEMA_STEP,
	SCHEMA_TARGET_COLLECTION,
	SEC_ALLOWED_ACTION,
	SEC_INVOCATION_TARGET,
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
	SCHEMA_ATTENDEE,
	SCHEMA_BOX,
	SCHEMA_BY_DAY,
	SCHEMA_BY_MONTH,
	SCHEMA_BY_MONTH_DAY,
	SCHEMA_CONTAINED_IN_PLACE,
	SCHEMA_CONTENT_LOCATION,
	SCHEMA_END_DATE,
	SCHEMA_EVENT_SCHEDULE,
	SCHEMA_EVENT_STATUS,
	SCHEMA_EXCEPT_DATE,
	SCHEMA_LATITUDE,
	SCHEMA_LOCATION,
	SCHEMA_LONGITUDE,
	SCHEMA_ORGANIZER,
	SCHEMA_REPEAT_COUNT,
	SCHEMA_SCHEDULED_TIME,
	SCHEMA_REPEAT_FREQUENCY,
	SCHEMA_SPATIAL_COVERAGE,
	SCHEMA_START_DATE,
	SCHEMA_END_TIME,
	SCHEMA_START_TIME,
	GEOSPARQL_AS_WKT,
	TASK_TERMS,
	WAS_RENAMED_FROM,
	WAS_RESHAPED_BY,
	WAS_REVISED_BY,
	WAS_STATED_BY,
} from "./vocabularies.js";
import { HAIBUN_NS, HAIBUN_PREFIX } from "./resource-identity.js";
import { ARTIFACTS_PATH, SOURCES_PATH } from "./served-paths.js";
import { SYMBOLS } from "./symbols.js";

/**
 * Link relation types are the set of semantic rels for node properties and edges.
 * Declaration order sets column display priority in result tables.
 *
 * `range` is the predicate's RDF range, the kind of value it points at:
 *   - "iri":       another resource (an IRI or node id). Renders as a navigable item.
 *   - "address":   the address of something that isn't a record: a web address, a DID, a vocabulary's term, or a path the
 *                  instance serves (`servedUnder`). A property states it as text, and RDF states it as an IRI where the text is
 *                  one. No edge carries it, so a store doesn't look for a record at its other end.
 *   - "literal":   a literal value (string, number, date). Renders as a filter.
 *   - "container": a multi-valued structure (bag, list or nested context).
 *                  Renders as a select or select-like control.
 *
 * This is a small subset of RDFS without a reasoner. It keeps `linkRelFromSemantic` a one-line lookup and not a
 * growing chain.
 *
 * Reply and conversation semantics use per-entry `subPropertyOf: PARENT_REL.inReplyTo`, and ancestry checks walk the chain through `isSubPropertyOf`.
 */
// C-DECISION: an address is a range of its own beside the IRI of a record. A relation of IRI range is an edge any record may hold
// (`isVocabularyEdge`), and a store looks for the record it reaches, which a web address or a DID doesn't name.
/** What a relation reaches: a record by its IRI, the address of something that isn't a record, a literal value, or a container of records.
 *  Each relation names its range through it. */
export const REL_RANGE = { iri: "iri", address: "address", literal: "literal", container: "container" } as const;
export type TRelRange = (typeof REL_RANGE)[keyof typeof REL_RANGE];

/**
 * The section of a resource's presentation that renders a property carrying this rel. The rel declares its bucket and
 * renderers read it. A bucket describes intent and not audience: every accessor (person, agent, LLM) receives all data,
 * and the bucket names only the layout position.
 *   "summary": a key field, which a view shows with the resource's name at its top: the name itself, and a value a reader reads
 *              the resource by, such as an Action's status.
 *   "body": the main content area, rendered as an iframe, prose or a structured body.
 *   "governance": control rules about the resource, such as accessLevel and capability bindings. They render in a
 *                  labelled governance section and aren't mixed into content fields.
 * A rel without a presentation renders in the regular field table.
 */
type TRelPresentation = "summary" | "body" | "governance";

/**
 * Optional per-rel metadata:
 *   servedUnder: the path an instance serves the rel's values under. A value is a path below it, which the served context expands
 *                   to the address on the instance that states the record.
 *   aliases: the terms of other vocabularies that state the same, which a write reads into the rel.
 *   hostOnly: the rel's values have a meaning only on the computer that holds the store.
 *   collects: an edge of the rel reaches a collection that its record is a member of. A record of any type may hold one.
 *   statesAuthority: the rel's values state who may do what, so only the code that checks a value writes it.
 * and aligned with RDFS:
 *   subPropertyOf: names one parent rel or several (rdfs:subPropertyOf). The rel inherits each parent's semantics
 *                   for ancestry walks.
 *   label: the human-readable display name (rdfs:label). Renderers show it in place of the raw rel string when it
 *                   is set.
 *   icon: a visual badge for the rel. Renderers show it next to the label in references, threads and discourse views.
 */

/** The section each presentation hint names, written once for every rel that states it and every view that reads it. */
export const REL_PRESENTATION: Record<TRelPresentation, TRelPresentation> = { summary: "summary", body: "body", governance: "governance" };

/** The rels that other rels name as a parent (`subPropertyOf`), written once for the rel and for each rel that names it. */
const PARENT_REL = {
	inReplyTo: "inReplyTo",
	inRoleOf: "inRoleOf",
	fromActor: "fromActor",
	toActor: "toActor",
	wasAttributedTo: "wasAttributedTo",
	wasInfluencedBy: "wasInfluencedBy",
	cites: "cites",
	startTime: "startTime",
	endTime: "endTime",
	intervalAfter: "intervalAfter",
} as const;

export const LinkRelations = {
	NAME: { rel: "name", uri: AS_NAME, range: REL_RANGE.literal, presentation: REL_PRESENTATION.summary },
	ADDITIONAL_TYPE: { rel: "additionalType", uri: SCHEMA_ADDITIONAL_TYPE, range: REL_RANGE.iri },
	RDF_SUBJECT: { rel: "rdfSubject", uri: RDF_SUBJECT, range: REL_RANGE.iri },
	RDF_PREDICATE: { rel: "rdfPredicate", uri: RDF_PREDICATE, range: REL_RANGE.iri },
	RDF_OBJECT: { rel: "rdfObject", uri: RDF_OBJECT, range: REL_RANGE.iri },
	// schema.org: another name a source states for what `name` names, such as the shorter form a later mention used. A record
	// holds its own name; two records of one individual are linked by sameAs, not by this.
	ALTERNATE_NAME: { rel: "alternateName", uri: SCHEMA_ALTERNATE_NAME, range: REL_RANGE.literal },
	// schema.org: the ordered steps of a HowTo. A saved waypoint's wayfare holds the lines it runs in this rel.
	STEP: { rel: "step", uri: SCHEMA_STEP, range: REL_RANGE.container, leadsOnward: true },
	PUBLISHED: { rel: "published", uri: AS_PUBLISHED, range: REL_RANGE.literal, subPropertyOf: PARENT_REL.startTime },
	ATTRIBUTED_TO: { rel: "attributedTo", uri: AS_ATTRIBUTED_TO, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.wasAttributedTo, rolePriority: 10, namesParty: true },
	// The addressee of an act: a message's recipients, a question's addressee, or the requester to whom a decision responds.
	// It is a toActor member, so an addressed act reads as a message from its attributed agent to its addressee.
	ADDRESSED_TO: { rel: "addressedTo", uri: AS_TO, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.toActor, rolePriority: 45, namesParty: true },
	// The actors to which an object is relevant, which ActivityStreams states as `audience` apart from the addressee: the group in
	// which a message is posted, or the verifier for which a presentation is made. It is a toActor member, after the addressee.
	AUDIENCE: { rel: "audience", uri: AS_AUDIENCE, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.toActor, rolePriority: 46, namesParty: true },
	CONTEXT: { rel: "groupedAs", uri: AS_CONTEXT, range: REL_RANGE.container, collects: true },
	UPDATED: { rel: "updated", uri: AS_UPDATED, range: REL_RANGE.literal },
	CONTENT: { rel: "content", uri: AS_CONTENT, range: REL_RANGE.literal, presentation: REL_PRESENTATION.body },
	HAS_BODY: { rel: "hasBody", uri: OA_HAS_BODY, range: REL_RANGE.iri, presentation: REL_PRESENTATION.body, leadsOnward: true },
	/** Why an annotation was made, as Web Annotation's motivations name it, such as `oa:tagging`. */
	MOTIVATED_BY: { rel: "motivatedBy", uri: OA_MOTIVATED_BY, range: REL_RANGE.iri },
	/** A concept's preferred label, which names it and makes its slug. */
	PREF_LABEL: { rel: "prefLabel", uri: SKOS_PREF_LABEL, range: REL_RANGE.literal },
	/** The broader concept a concept narrows. */
	BROADER: { rel: "broader", uri: SKOS_BROADER, range: REL_RANGE.iri },
	/** A concept of another scheme that a concept matches exactly. */
	EXACT_MATCH: { rel: "exactMatch", uri: SKOS_EXACT_MATCH, range: REL_RANGE.iri },
	/** When a record stopped holding, as a recalled agent proposal does, which a reader keeps and doesn't repeat. */
	INVALIDATED_AT_TIME: { rel: "invalidatedAtTime", uri: PROV_INVALIDATED_AT_TIME, range: REL_RANGE.literal },
	TARGET: { rel: "hasTarget", uri: OA_HAS_TARGET, range: REL_RANGE.iri },
	MEDIA_TYPE: { rel: "mediaType", uri: AS_MEDIA_TYPE, range: REL_RANGE.literal },
	/** The SHA-256 of a Body's forms, which an anchor into the Body's record states as the text it quoted. */
	CONTENT_DIGEST: { rel: "contentDigest", uri: SCHEMA_SHA256, range: REL_RANGE.literal },
	/** The digest of the Bodies of an anchor's source as the anchor's writer read them, which a store compares with the Bodies it holds. */
	SOURCE_DIGEST: { rel: "sourceDigest", uri: hbnTerm("sourceDigest"), range: REL_RANGE.literal },
	IN_REPLY_TO: { rel: PARENT_REL.inReplyTo, uri: AS_IN_REPLY_TO, range: REL_RANGE.iri },
	ATTACHMENT: { rel: "attachment", uri: AS_ATTACHMENT, range: REL_RANGE.iri, leadsOnward: true },
	TAG: { rel: "tag", uri: AS_TAG, range: REL_RANGE.literal },
	IDENTIFIER: { rel: "identifier", uri: DCTERMS_IDENTIFIER, range: REL_RANGE.literal },
	URL: { rel: "url", uri: AS_URL, range: REL_RANGE.address },
	// schema.org: a work references an entity it names but doesn't describe (schema:mentions). A body-bearing individual,
	// such as an email or a document, has this edge to each person, place, organization or other entity extracted from it.
	// An untyped link also states this rel. A link whose text doesn't name a property type still indicates that the text refers to its target.
	MENTIONS: { rel: "mentions", uri: SCHEMA_MENTIONS, range: REL_RANGE.iri },
	// CiTO (Citation Typing Ontology): one work cites another. The refinement states that the citing work offers the cited
	// passage as evidence for its statements. A feature that cites the requirement it exercises states the refinement, so
	// "which requirements are evidenced" is a query over stored facts and not a naming convention.
	CITES: { rel: PARENT_REL.cites, uri: CITO_CITES, range: REL_RANGE.iri },
	CITES_AS_EVIDENCE: { rel: "citesAsEvidence", uri: CITO_CITES_AS_EVIDENCE, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.cites },
	// W3C Web Annotation (oa:) anchors an annotation inside its source. An annotating Note's hasTarget points at an
	// oa:SpecificResource. The SpecificResource names the whole document (hasSource) and the anchored segment
	// (hasSelector). The segment is a TextQuoteSelector whose exact, prefix and suffix quote the text, so the anchor
	// remains valid after re-import and re-rendering.
	HAS_SOURCE: { rel: "hasSource", uri: OA_HAS_SOURCE, range: REL_RANGE.iri },
	HAS_SELECTOR: { rel: "hasSelector", uri: OA_HAS_SELECTOR, range: REL_RANGE.iri, leadsOnward: true },
	EXACT: { rel: "exact", uri: OA_EXACT, range: REL_RANGE.literal, presentation: REL_PRESENTATION.summary },
	PREFIX: { rel: "prefix", uri: OA_PREFIX, range: REL_RANGE.literal },
	SUFFIX: { rel: "suffix", uri: OA_SUFFIX, range: REL_RANGE.literal },
	// A FragmentSelector locates a part of a document or media by a fragment of its address (rdf:value), in the form the
	// specification it names (dcterms:conformsTo) defines: a PDF's page, a span of audio or video, a region of an image.
	VALUE: { rel: "value", uri: RDF_VALUE, range: REL_RANGE.literal, presentation: REL_PRESENTATION.summary },
	CONFORMS_TO: { rel: "conformsTo", uri: DCTERMS_CONFORMS_TO, range: REL_RANGE.iri },
	// A linking annotation (oa:motivation oa:linking) is a cross-reference. The note anchored at one passage points at
	// another passage in the same source. It is an edge from the annotating Note to the linked SpecificResource, so a
	// reader who follows the note reaches the section it references. The note's text is its body (oa:hasBody), and the
	// passage is what the text refers to, which Dublin Core names.
	LINKS_TO: { rel: "linksTo", uri: DCTERMS_REFERENCES, range: REL_RANGE.iri },
	// PROV-O: provenance and lineage
	// Entity → the responsible Agent: the party a node is attributed to, or the instance that produced it. It is the
	// provenance attribution edge, and the super-property of each relation that names whom a record is attributed to under a
	// vocabulary's own term: a note's `as:attributedTo`, an article's `schema:author`, a Like's `as:actor`, a credential's issuer. A
	// query over it finds whom a record of any type is attributed to. It is a role attribution through fromActor, and fromActor is a
	// sub-property of the broad role super-property inRoleOf below. The polymorphic view's HypermediaRole grouping axis therefore
	// derives it (see roleRels).
	WAS_ATTRIBUTED_TO: {
		rel: PARENT_REL.wasAttributedTo,
		uri: PROV_WAS_ATTRIBUTED_TO,
		range: REL_RANGE.iri,
		subPropertyOf: PARENT_REL.fromActor,
		rolePriority: 20,
		namesParty: true,
	},
	// Agent → the agent it acts for: a key a delegation names acts for the key that signed the delegation.
	HAD_PLAN: { rel: "hadPlan", uri: PROV_HAD_PLAN, range: REL_RANGE.iri },
	ACTED_ON_BEHALF_OF: { rel: "actedOnBehalfOf", uri: PROV_ACTED_ON_BEHALF_OF, range: REL_RANGE.iri, namesParty: true },
	// What an activity produced, such as the commits of a task.
	GENERATED: { rel: "generated", uri: PROV_GENERATED, range: REL_RANGE.iri, leadsOnward: true },
	WAS_GENERATED_BY: { rel: "wasGeneratedBy", uri: PROV_WAS_GENERATED_BY, range: REL_RANGE.iri },
	// The step that last changed a held record, whose performer wrote the version the store holds.
	WAS_REVISED_BY: { rel: "wasRevisedBy", uri: WAS_REVISED_BY, range: REL_RANGE.iri },
	// PROV's upper relation of every influence on a record. It classifies the relations that name one PROV has no term for, and no record states it.
	WAS_INFLUENCED_BY: { rel: PARENT_REL.wasInfluencedBy, uri: PROV_WAS_INFLUENCED_BY, range: REL_RANGE.iri, abstract: true },
	// Each update that rewrote a held record into another shape. It isn't a writer of the record.
	WAS_RESHAPED_BY: { rel: "wasReshapedBy", uri: WAS_RESHAPED_BY, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.wasInfluencedBy },
	// Each id the record had before an update named it as its type does now.
	WAS_RENAMED_FROM: { rel: "wasRenamedFrom", uri: WAS_RENAMED_FROM, range: REL_RANGE.iri },
	// What a model's turn has on a record it wrote. The store states it of each record that a turn writes, and it stays as other writers change the record.
	QUALIFIED_INFLUENCE: { rel: "qualifiedInfluence", uri: PROV_QUALIFIED_INFLUENCE, range: REL_RANGE.iri },
	// The activity whose outcome a record states, as its writer names it: a reading of a text, or a step. The store states what wrote the record.
	WAS_STATED_BY: { rel: "wasStatedBy", uri: WAS_STATED_BY, range: REL_RANGE.iri },
	// The record from whose content a record was derived: the document or the message that names a person.
	WAS_DERIVED_FROM: { rel: "wasDerivedFrom", uri: PROV_WAS_DERIVED_FROM, range: REL_RANGE.iri },
	// What an activity read to do its work. A Reading names the text whose links it turned into statements.
	USED: { rel: "used", uri: PROV_USED, range: REL_RANGE.iri },
	// The statements a reading asserted. A later reading of the same source retracts these statements.
	STATED: { rel: "stated", uri: hbnTerm("stated"), range: REL_RANGE.container, leadsOnward: true },
	WAS_INFORMED_BY: { rel: "wasInformedBy", uri: PROV_WAS_INFORMED_BY, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo },
	INVALIDATED: { rel: "invalidated", uri: PROV_INVALIDATED, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo },
	WAS_STARTED_BY: { rel: "wasStartedBy", uri: PROV_WAS_STARTED_BY, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo },
	// The activity that ended another: the step of a start-up that ended a record an interrupted actuality left without an end.
	WAS_ENDED_BY: { rel: "wasEndedBy", uri: PROV_WAS_ENDED_BY, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo },
	STARTED_AT_TIME: { rel: "startedAtTime", uri: PROV_STARTED_AT_TIME, range: REL_RANGE.literal, subPropertyOf: PARENT_REL.startTime },
	ENDED_AT_TIME: { rel: "endedAtTime", uri: PROV_ENDED_AT_TIME, range: REL_RANGE.literal, subPropertyOf: PARENT_REL.endTime },
	// The time the system generated this entity's representation. Every persisted object requires it. as:published holds the content's own time.
	GENERATED_AT_TIME: { rel: "generatedAtTime", uri: PROV_GENERATED_AT_TIME, range: REL_RANGE.literal },
	/** The time a record was written, or last rewritten. A reader following actuality orders its records by this time. */
	RECORDED_AT_TIME: { rel: "recordedAtTime", uri: hbnTerm("recordedAtTime"), range: REL_RANGE.literal },
	// SOSA / W3C SSN, observation and sensing
	PHENOMENON_TIME: { rel: "phenomenonTime", uri: SOSA_PHENOMENON_TIME, range: REL_RANGE.literal },
	RESULT_TIME: { rel: "resultTime", uri: SOSA_RESULT_TIME, range: REL_RANGE.literal },
	HAS_RESULT: { rel: "hasResult", uri: SOSA_HAS_RESULT, range: REL_RANGE.container, leadsOnward: true },
	MADE_BY_SENSOR: { rel: "madeBySensor", uri: SOSA_MADE_BY_SENSOR, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo },
	OBSERVED_PROPERTY: { rel: "observedProperty", uri: SOSA_OBSERVED_PROPERTY, range: REL_RANGE.literal },
	// schema.org: action outcomes
	SCHEMA_OBJECT: { rel: "schemaObject", uri: SCHEMA_OBJECT, range: REL_RANGE.literal },
	SCHEMA_RESULT: { rel: "schemaResult", uri: SCHEMA_RESULT, range: REL_RANGE.literal },
	// schema.org: what an action needs to be performed with, such as a browser.
	INSTRUMENT: { rel: "instrument", uri: SCHEMA_INSTRUMENT, range: REL_RANGE.literal },
	// haibun: the command that shows a task done.
	CHECK: { rel: "check", uri: TASK_TERMS.check, range: REL_RANGE.literal },
	// haibun: the work branch an agent claims a task on, which a row states after its `Branch:` label.
	BRANCH: { rel: "branch", uri: TASK_TERMS.branch, range: REL_RANGE.literal },
	// schema.org: the reason an action failed, stated on that action.
	ERROR: { rel: "error", uri: SCHEMA_ERROR, range: REL_RANGE.literal },
	REPLACEE: { rel: "replacee", uri: SCHEMA_REPLACEE, range: REL_RANGE.literal },
	ACTION_STATUS: { rel: "actionStatus", uri: SCHEMA_ACTION_STATUS, range: REL_RANGE.literal, presentation: REL_PRESENTATION.summary },
	TARGET_COLLECTION: { rel: "targetCollection", uri: SCHEMA_TARGET_COLLECTION, range: REL_RANGE.iri },
	PART_OF: { rel: "isPartOf", uri: SCHEMA_IS_PART_OF, range: REL_RANGE.iri },
	PRECEDED_BY: { rel: "precededBy", uri: hbnTerm("precededBy"), range: REL_RANGE.iri },
	// Scheduling rels for a task's times, durations and prerequisites. A calendar reads each through isSubPropertyOf, so a rel of any vocabulary
	// (PROV, schema, hbn) that names one of these as its parent is read as it.
	/** When a thing starts and ends, a DateTime literal (https://schema.org/startTime, https://schema.org/endTime): the times the calendar
	 *  places a record at, which a record states through these or a subproperty, such as prov:startedAtTime. */
	START_TIME: { rel: PARENT_REL.startTime, uri: SCHEMA_START_TIME, range: REL_RANGE.literal },
	END_TIME: { rel: PARENT_REL.endTime, uri: SCHEMA_END_TIME, range: REL_RANGE.literal },
	/** How long a thing lasts, an ISO 8601 duration (https://schema.org/duration): the span a calendar places a record for where it states no end. */
	DURATION: { rel: "duration", uri: SCHEMA_DURATION, range: REL_RANGE.literal },
	/** How long what shows a thing holds after it was shown, an ISO 8601 duration (https://schema.org/validFor): a requirement whose latest assertion is older is stale. */
	VALID_FOR: { rel: "validFor", uri: SCHEMA_VALID_FOR, range: REL_RANGE.literal },
	/** What a record derives from, as its writer states it in text, such as the review that asked for a task. */
	SOURCE: { rel: "source", uri: DC_SOURCE, range: REL_RANGE.literal },
	/** How long a task is estimated to take to complete, an ISO 8601 duration: iCalendar's ESTIMATED-DURATION (https://www.rfc-editor.org/rfc/rfc10051.html#section-10.1),
	 *  which no RDF vocabulary names. */
	ESTIMATED_DURATION: { rel: "estimatedDuration", uri: hbnTerm("estimatedDuration"), range: REL_RANGE.literal },
	// An event's times, its schedule and who and where it is (https://schema.org/Event, https://schema.org/Schedule), which iCalendar's VEVENT
	// and RRULE state. An event's dates are its start and end, so a calendar places an event as it places any record that states a time.
	START_DATE: { rel: "startDate", uri: SCHEMA_START_DATE, range: REL_RANGE.literal, subPropertyOf: PARENT_REL.startTime },
	END_DATE: { rel: "endDate", uri: SCHEMA_END_DATE, range: REL_RANGE.literal, subPropertyOf: PARENT_REL.endTime },
	LOCATION: { rel: "location", uri: SCHEMA_LOCATION, range: REL_RANGE.literal },
	// Canonical WGS84 position and geometry relations. `geo:lat` and `geo:long` normalize into `latitude` and `longitude` on write.
	LATITUDE: { rel: "latitude", uri: SCHEMA_LATITUDE, range: REL_RANGE.literal, aliases: [GEO_LAT] },
	LONGITUDE: { rel: "longitude", uri: SCHEMA_LONGITUDE, range: REL_RANGE.literal, aliases: [GEO_LONG] },
	AS_WKT: { rel: "asWKT", uri: GEOSPARQL_AS_WKT, range: REL_RANGE.literal },
	BOX: { rel: "box", uri: SCHEMA_BOX, range: REL_RANGE.literal },
	CONTENT_LOCATION: { rel: "contentLocation", uri: SCHEMA_CONTENT_LOCATION, range: REL_RANGE.iri },
	// The place that contains a place (https://schema.org/containedInPlace), where `location` states where an event or an organization is.
	CONTAINED_IN_PLACE: { rel: "containedInPlace", uri: SCHEMA_CONTAINED_IN_PLACE, range: REL_RANGE.iri },
	SPATIAL_COVERAGE: { rel: "spatialCoverage", uri: SCHEMA_SPATIAL_COVERAGE, range: REL_RANGE.iri },
	ORGANIZER: { rel: "organizer", uri: SCHEMA_ORGANIZER, range: REL_RANGE.literal, namesParty: true },
	ATTENDEE: { rel: "attendee", uri: SCHEMA_ATTENDEE, range: REL_RANGE.literal, namesParty: true },
	EVENT_STATUS: { rel: "eventStatus", uri: SCHEMA_EVENT_STATUS, range: REL_RANGE.iri },
	EVENT_SCHEDULE: { rel: "eventSchedule", uri: SCHEMA_EVENT_SCHEDULE, range: REL_RANGE.iri },
	REPEAT_FREQUENCY: { rel: "repeatFrequency", uri: SCHEMA_REPEAT_FREQUENCY, range: REL_RANGE.literal },
	REPEAT_COUNT: { rel: "repeatCount", uri: SCHEMA_REPEAT_COUNT, range: REL_RANGE.literal },
	BY_DAY: { rel: "byDay", uri: SCHEMA_BY_DAY, range: REL_RANGE.iri },
	BY_MONTH: { rel: "byMonth", uri: SCHEMA_BY_MONTH, range: REL_RANGE.literal },
	BY_MONTH_DAY: { rel: "byMonthDay", uri: SCHEMA_BY_MONTH_DAY, range: REL_RANGE.literal },
	EXCEPT_DATE: { rel: "exceptDate", uri: SCHEMA_EXCEPT_DATE, range: REL_RANGE.literal },
	/** When a task is planned to start (https://schema.org/scheduledTime), an ISO 8601 DateTime literal. It isn't under `schema:startTime`, so a task that
	 *  states it alone doesn't read as started. */
	SCHEDULED_TIME: { rel: "scheduledTime", uri: SCHEMA_SCHEDULED_TIME, range: REL_RANGE.literal },
	/** When a task is forecast to start and end, an ISO 8601 DateTime literal: where a schedule places a task that states no start, which a calendar draws
	 *  as a forecast beside the dated tasks. */
	FORECAST_START: { rel: "forecastStart", uri: hbnTerm("forecastStart"), range: REL_RANGE.literal },
	FORECAST_END: { rel: "forecastEnd", uri: hbnTerm("forecastEnd"), range: REL_RANGE.literal },
	/** The worker a schedule forecasts a task on, the lane a calendar draws its bar in when it groups by this relation. */
	FORECAST_AGENT: { rel: "forecastAgent", uri: hbnTerm("forecastAgent"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.fromActor, rolePriority: 41, namesParty: true },
	/** Why a schedule places a task nowhere, as the schedule states it: a task that states a reason holds no forecast start or end. */
	FORECAST_UNPLACED: { rel: "forecastUnplaced", uri: hbnTerm("forecastUnplaced"), range: REL_RANGE.literal },
	// A task that starts only after another ends: the order a prerequisite states, which a calendar reads.
	INTERVAL_AFTER: { rel: PARENT_REL.intervalAfter, uri: TIME_INTERVAL_AFTER, range: REL_RANGE.iri },
	DEPENDS_ON: { rel: "dependsOn", uri: hbnTerm("dependsOn"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.intervalAfter },
	// haibun-native discourse speech acts. Each is a sub-property of inReplyTo.
	MEASURE: { rel: "measure", uri: hbnTerm("measure"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo, label: "Measure", icon: SYMBOLS.measure.glyph },
	NARRATE: { rel: "narrate", uri: hbnTerm("narrate"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo, label: "Narrate", icon: SYMBOLS.narrate.glyph },
	QUESTION: { rel: "question", uri: hbnTerm("question"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo, label: "Question", icon: SYMBOLS.question.glyph },
	PLAY: { rel: "play", uri: hbnTerm("play"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo, label: "Play", icon: SYMBOLS.play.glyph },
	CHANGE_REQUEST: {
		rel: "changeRequest",
		uri: hbnTerm("changeRequest"),
		range: REL_RANGE.iri,
		subPropertyOf: PARENT_REL.inReplyTo,
		label: "Change request",
		icon: SYMBOLS.request.glyph,
	},
	GRANT: { rel: "grant", uri: hbnTerm("grant"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo, label: "Grant", icon: SYMBOLS.grant.glyph },
	DENY: { rel: "deny", uri: hbnTerm("deny"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo, label: "Deny", icon: SYMBOLS.deny.glyph },
	INVOKE: { rel: "invoke", uri: hbnTerm("invoke"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo, label: "Invoke", icon: SYMBOLS.invoke.glyph },
	REVOKE: { rel: "revoke", uri: hbnTerm("revoke"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inReplyTo, label: "Revoke", icon: SYMBOLS.revoked.glyph },
	// Other haibun-native rels
	SEQ_PATH: { rel: "seqPath", uri: hbnTerm("seqPath"), range: REL_RANGE.iri },
	// The source file a record names, such as the feature a step was written in: the package that holds the file and its path from the top
	// of its repository, which is its address below the path the instance serves its sources under. It is a location and not the record's
	// identity.
	SOURCE_PATH: { rel: "sourcePath", uri: hbnTerm("sourcePath"), range: REL_RANGE.address, servedUnder: SOURCES_PATH },
	// The path of a file under which actuality serves a record's artifact, which a store that removes the record removes the file of
	// where no other record names it. A type declares it on the field that holds the path.
	ARTIFACT_PATH: { rel: "artifactPath", uri: hbnTerm("artifactPath"), range: REL_RANGE.address, servedUnder: ARTIFACTS_PATH },
	// The path of a document from the directory its writer reads files in, which a link in another document names it by (`locatingField`). The
	// record's own address serves the document, so the path is text.
	FILE_PATH: { rel: "filePath", uri: hbnTerm("filePath"), range: REL_RANGE.literal },
	// A directory or a file that has a meaning only on the computer that holds it. A read of a store leaves the field out, except the
	// read of a backup kept on that computer.
	HOST_PATH: { rel: "hostPath", uri: hbnTerm("hostPath"), range: REL_RANGE.literal, hostOnly: true },
	// The stepper and action that ran for a step, as `Stepper.action`. The step's text states the request, and this rel states the call.
	CALLED: { rel: "called", uri: hbnTerm("called"), range: REL_RANGE.literal },
	HOST_ID: { rel: "hostId", uri: hbnTerm("hostId"), range: REL_RANGE.literal },
	/** Whether a step ran in this process or on another host. */
	RAN_VIA: { rel: "ranVia", uri: hbnTerm("ranVia"), range: REL_RANGE.literal },
	/** The host that ran a step when another host ran it. */
	RAN_ON: { rel: "ranOn", uri: hbnTerm("ranOn"), range: REL_RANGE.address },
	ACCESS_LEVEL: { rel: "accessLevel", uri: hbnTerm("accessLevel"), range: REL_RANGE.literal, presentation: REL_PRESENTATION.governance },
	MEASUREMENT_KIND: { rel: "measurementKind", uri: hbnTerm("measurementKind"), range: REL_RANGE.literal },
	SHAPE_DIGEST: { rel: "shapeDigest", uri: hbnTerm("shapeDigest"), range: REL_RANGE.container },
	/** A digest of a text field, by which a store indexes a text too long for an index entry. */
	TEXT_DIGEST: { rel: "textDigest", uri: hbnTerm("textDigest"), range: REL_RANGE.literal },
	OUTCOME_REASON: { rel: "outcomeReason", uri: hbnTerm("outcomeReason"), range: REL_RANGE.literal },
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
	ICON: { rel: "icon", uri: hbnTerm("icon"), range: REL_RANGE.literal },
	PRESENTATION: { rel: "presentation", uri: hbnTerm("presentation"), range: REL_RANGE.literal },
	// W3C Security (sec:): controllers, delegation, key material and proofs (DID and zcap-LD vocabulary)
	CONTROLLER: { rel: "controller", uri: SEC_CONTROLLER_PROPERTY, range: REL_RANGE.iri, namesParty: true, leadsOnward: true },
	/** An endpoint a principal publishes. A reader reaches the deployment through it. DID Core states a controller's
	 *  services this way. */
	SERVICE: { rel: "service", uri: DID_SERVICE, range: REL_RANGE.iri },
	ALLOWED_ACTION: { rel: "allowedAction", uri: SEC_ALLOWED_ACTION, range: REL_RANGE.literal, presentation: REL_PRESENTATION.governance, statesAuthority: true },
	/** The address a capability permits its actions at, which ZCAP-LD names its invocation target. */
	INVOCATION_TARGET: { rel: "invocationTarget", uri: SEC_INVOCATION_TARGET, range: REL_RANGE.address, leadsOnward: true },
	CAPABILITY_ACTION: { rel: "capabilityAction", uri: SEC_CAPABILITY_ACTION, range: REL_RANGE.literal, presentation: REL_PRESENTATION.governance },
	/** The capability an act was performed under, as ZCAP-LD's invocation names it. */
	CAPABILITY: { rel: "capability", uri: SEC_CAPABILITY_PROPERTY, range: REL_RANGE.iri, presentation: REL_PRESENTATION.governance },
	PUBLIC_KEY: { rel: "publicKey", uri: SEC_PUBLIC_KEY_MULTIBASE, range: REL_RANGE.literal },
	EXPIRES: { rel: "expires", uri: SEC_EXPIRATION, range: REL_RANGE.literal },
	REVOKED: { rel: "revoked", uri: SEC_REVOKED, range: REL_RANGE.literal, presentation: REL_PRESENTATION.governance, statesAuthority: true },
	PROOF: { rel: "proof", uri: SEC_PROOF, range: REL_RANGE.iri },
	// A record's validity window in general haibun-native terms. Any record can carry one, such as a permit, an offer or a
	// certificate. A consumer whose standard names its own validity terms keeps these rels for behaviour and overrides
	// the served IRI per field (TTermPropertyDef).
	VALID_FROM: { rel: "validFrom", uri: hbnTerm("validFrom"), range: REL_RANGE.literal },
	VALID_UNTIL: { rel: "validUntil", uri: hbnTerm("validUntil"), range: REL_RANGE.literal },
	// The role attribution super-property. It is the broad term over every predicate that names the party to which a node is
	// attributed. It is broader than prov:wasAttributedTo because a role target need not be a prov:Agent. An artifact
	// published to a registry groups under that registry, which is a publication target and not an agent. So
	// prov:wasAttributedTo is a sub-property of inRoleOf and not the reverse. The role grouping axis derives its predicate
	// set from every rel declared subPropertyOf inRoleOf (roleRels below) and every consumer edge declared with an actor
	// rel. The ontology determines the set, and a hand-kept array doesn't.
	IN_ROLE_OF: { rel: PARENT_REL.inRoleOf, uri: hbnTerm("inRoleOf"), range: REL_RANGE.iri, abstract: true },
	// Directional actor super-properties under inRoleOf. A sequence needs the direction, and the grouping axis doesn't.
	// fromActor is the source actor of an entity: its creator, sender or responsible agent. toActor is the destination
	// actor: its subject, recipient, addressee, audience or registry. Both are sub-properties of inRoleOf, so every concrete actor rel
	// declared under one is also a role rel, because roleRels derives transitively. The split adds direction and doesn't
	// remove a role rel. An Actor is a prov:Agent ≡ as:Actor ≡ foaf:Agent. Across vocabularies, a sequence reads any entity
	// that carries a fromActor and a toActor as a message from source to target, without per-type rules.
	// Both are abstract. Each is a classification target like inRoleOf and never a written edge label. A consumer's domain
	// declaration uses them as upper ontology pointers. An edge declared `{ rel: PARENT_REL.fromActor, iri: "<its own term>" }`
	// classifies under the pointer and serves its own vocabulary IRI, so consumer vocabularies don't appear here.
	FROM_ACTOR: { rel: PARENT_REL.fromActor, uri: hbnTerm("fromActor"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inRoleOf, abstract: true, namesParty: true },
	TO_ACTOR: { rel: PARENT_REL.toActor, uri: hbnTerm("toActor"), range: REL_RANGE.iri, subPropertyOf: PARENT_REL.inRoleOf, abstract: true, namesParty: true, leadsOnward: true },
	// Concrete general actor rels. The graph edge label a stepper writes is the rel string, because the role merge
	// matches the quad predicate against the edge label. Each rel declares its direction (fromActor for the source,
	// toActor for the destination) and its rolePriority. The highest-priority role edge names a node's container or lane
	// when the node carries several. Consumer-declared edges share this view ordering and carry their own rolePriority
	// in their domain declarations.
	PERFORMED_BY: { rel: "performedBy", uri: PROV_WAS_ASSOCIATED_WITH, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.fromActor, rolePriority: 40, namesParty: true },
	AUTHOR: { rel: "author", uri: SCHEMA_AUTHOR, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.wasAttributedTo, rolePriority: 30, namesParty: true },
	// The agent a planned row names as its owner, whose address the row's `Agent:` label states as the did of an Agent record.
	AGENT: { rel: "agent", uri: SCHEMA_AGENT, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.fromActor, rolePriority: 40, namesParty: true },
	// The general destination actor: the party or point that receives an activity, such as the endpoint a request calls.
	// Consumers declare their own `toActor` rels (recipient, …). A sequence reads it as the lifeline that
	// receives a message.
	AS_TARGET: { rel: "target", uri: AS_TARGET, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.toActor, rolePriority: 40 },
	// The direct object of an act, such as an edit's file. addressedTo holds the act's addressee and target holds its
	// destination.
	AS_OBJECT: { rel: "object", uri: AS_OBJECT, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.toActor, rolePriority: 50 },
	// The actor that performs an activity, such as the follower of a Follow, whose object is the actor it follows. The record of the
	// activity is the actor's, so it is attributed to the actor.
	AS_ACTOR: { rel: "actor", uri: AS_ACTOR, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.wasAttributedTo, rolePriority: 40, namesParty: true },
	SAME_AS: { rel: "sameAs", uri: SCHEMA_SAME_AS, range: REL_RANGE.iri },
	REQUIRES: { rel: "requires", uri: DCTERMS_REQUIRES, range: REL_RANGE.iri, subPropertyOf: PARENT_REL.intervalAfter },
	REPLACES: { rel: "replaces", uri: DCTERMS_REPLACES, range: REL_RANGE.iri },
	// A revision's record: the earlier state of a record, which an edit of a type that keeps its revisions writes.
	REVISION_OF: { rel: "revisionOf", uri: DCTERMS_IS_VERSION_OF, range: REL_RANGE.iri },
	IS_RELATED_TO: { rel: "isRelatedTo", uri: SCHEMA_IS_RELATED_TO, range: REL_RANGE.iri },
	/** The record that depicts this one, by default what a type states as `displayImage` beside its `displayLabel`. */
	IMAGE: { rel: "image", uri: SCHEMA_IMAGE, range: REL_RANGE.iri },
	/** The record that sounds this one, such as a cat's miaow. */
	AUDIO: { rel: "audio", uri: SCHEMA_AUDIO, range: REL_RANGE.iri },
} as const;

/** Every declared relation, keyed by its rel. It is built once because every projected property of every record looks
 *  up its rel, and a lookup would otherwise scan the whole vocabulary. */
const RELATION_BY_REL: ReadonlyMap<string, (typeof LinkRelations)[keyof typeof LinkRelations]> = new Map(Object.values(LinkRelations).map((entry) => [entry.rel, entry]));

/** The relations that link a record to the place it is at, so a record without a position takes that of the place. */
export const PLACE_LINK_RELS: ReadonlySet<string> = new Set(
	[LinkRelations.LOCATION, LinkRelations.CONTENT_LOCATION, LinkRelations.SPATIAL_COVERAGE, LinkRelations.CONTAINED_IN_PLACE].map(({ rel }) => rel),
);

/** The namespaces of the standards and of haibun's own terms, by prefix. */
const TERM_NAMESPACES: Readonly<Record<string, string>> = { ...NAMESPACE, [HAIBUN_PREFIX]: HAIBUN_NS };

/** The terms of each relation that a store acts on, expanded: one that states a place, who may do what, or a value of this computer alone. */
const ENFORCED_RELATIONS = Object.values(LinkRelations)
	.filter((entry) => "hostOnly" in entry || "statesAuthority" in entry || (SPATIAL_PREDICATE_TERMS as readonly string[]).includes(entry.uri))
	.map((entry) => ({ rel: entry.rel, iris: [entry.uri, ...("aliases" in entry ? entry.aliases : [])].map((term) => comparableIri(term, TERM_NAMESPACES)) }));

/** Returns the relations that a store acts on and `term`, a compact or an expanded IRI, is a term of. `declared` holds the prefixes that the type of the term binds itself. */
export function enforcedRelationsOf(term: string, declared: Readonly<Record<string, string>> = {}): string[] {
	const iri = comparableIri(term, { ...TERM_NAMESPACES, ...declared });
	return ENFORCED_RELATIONS.flatMap(({ rel, iris }) => (iris.includes(iri) ? [rel] : []));
}

/** Returns a rel's RDF range, or undefined for an undeclared rel. */
export function getRelRange(rel: string): TRelRange | undefined {
	return RELATION_BY_REL.get(rel)?.range;
}

/** Whether a record states what a relation of the range `range` reaches as the text of a field: a literal or an address. */
export const isTextRange = (range: TRelRange | undefined): boolean => range === REL_RANGE.literal || range === REL_RANGE.address;

/** Returns the path an instance serves the values of a rel under, where the rel declares one: a value is a path below it. */
export function servedUnder(rel: string): string | undefined {
	return (RELATION_BY_REL.get(rel) as { servedUnder?: string } | undefined)?.servedUnder;
}

/** Whether the values of a rel have a meaning only on the computer that holds the store, so a read leaves them out. */
export const isHostOnly = (rel: string): boolean => (RELATION_BY_REL.get(rel) as { hostOnly?: boolean } | undefined)?.hostOnly === true;

/** Whether an edge `rel` places its record in the collection it reaches, so what covers the collection covers the record. */
export const placesInCollection = (rel: string): boolean => (RELATION_BY_REL.get(rel) as { collects?: boolean } | undefined)?.collects === true;

/** Whether the values of a rel state who may do what, so a type that holds one marks its field `writtenByEngine`. */
export const statesAuthority = (rel: string): boolean => (RELATION_BY_REL.get(rel) as { statesAuthority?: boolean } | undefined)?.statesAuthority === true;

/** Whether a rel names a party, so a field under it declares who states the party. */
export const namesParty = (rel: TRel): rel is TPartyRel => (RELATION_BY_REL.get(rel) as { namesParty?: boolean } | undefined)?.namesParty === true;

/** The relations whose target comes after the record that links it, and each under one: what a record carries or produced, who holds it, who it is addressed to, and what it acts on. The target
 *  of every other relation comes before the record: what it follows from, who made it, or what it is part of. */
const ONWARD_RELS: readonly string[] = Object.values(LinkRelations).flatMap((entry) => ("leadsOnward" in entry ? [entry.rel] : []));
/** Whether the target of a rel comes after the record that links it, so a drawing that reads in order places it after. */
export const leadsOnward = (rel: string): boolean => ONWARD_RELS.some((onward) => isSubPropertyOf(rel, onward));

/** Returns a rel's declared presentation hint. Clients render a rel that declares one outside the default field table. Other rels render as regular field cells. */
export function getRelPresentation(rel: string): TRelPresentation | undefined {
	return (RELATION_BY_REL.get(rel) as { presentation?: TRelPresentation } | undefined)?.presentation;
}

type TLinkRelation = (typeof LinkRelations)[keyof typeof LinkRelations];
export type TRel = TLinkRelation["rel"];
/** The relations that name a party: who made, sent, received, controls or acts in what a record states. A field under one declares who states the party (`TMaker`). */
export type TPartyRel = Extract<TLinkRelation, { namesParty: true }>["rel"];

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
	wasRevisedBy: { rel: LinkRelations.WAS_REVISED_BY.rel },
	wasReshapedBy: { rel: LinkRelations.WAS_RESHAPED_BY.rel },
	wasRenamedFrom: { rel: LinkRelations.WAS_RENAMED_FROM.rel },
	qualifiedInfluence: { rel: LinkRelations.QUALIFIED_INFLUENCE.rel },
	wasStatedBy: { rel: LinkRelations.WAS_STATED_BY.rel },
	wasDerivedFrom: { rel: LinkRelations.WAS_DERIVED_FROM.rel },
	sameAs: { rel: LinkRelations.SAME_AS.rel },
	requires: { rel: LinkRelations.REQUIRES.rel },
	replaces: { rel: LinkRelations.REPLACES.rel },
	isRelatedTo: { rel: LinkRelations.IS_RELATED_TO.rel },
} as const;

type TEdgePredicate = keyof typeof EdgePredicates;
/** The edge predicates whose relation names a party. */
export type TPartyPredicate = { [K in TEdgePredicate]: (typeof EdgePredicates)[K]["rel"] extends TPartyRel ? K : never }[TEdgePredicate];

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

/** Each declared rel with every rel above it, itself included, reached through `subPropertyOf`. A rel can be a sub-property of several upper concepts, such as a start-date
 *  rel that is both a temporal instant and a gantt start. The set a walk grows ends it on a cycle of declarations. */
const RELS_ABOVE: ReadonlyMap<string, ReadonlySet<string>> = new Map(
	[...RELATION_BY_REL.keys()].map((rel) => {
		const above = new Set([rel]);
		for (const current of above)
			for (const parent of [(RELATION_BY_REL.get(current) as { subPropertyOf?: string | string[] } | undefined)?.subPropertyOf ?? []].flat()) above.add(parent);
		return [rel, above];
	}),
);

/** An RDFS-style ancestry check: whether `rel` is `ancestorRel` or reaches it transitively through `subPropertyOf`. It applies to any rel hierarchy, not only reply semantics. */
export const isSubPropertyOf = (rel: string, ancestorRel: string): boolean => rel === ancestorRel || RELS_ABOVE.get(rel)?.has(ancestorRel) === true;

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

/** The relations a store alone states of a record: the activity that wrote its first version, the one that wrote its latest, and each update that rewrote it into another shape. Each names
 *  an activity, whose record states who performed it. A read of who wrote a record follows the first two (`writingActivities`). */
export const WRITING_ACTIVITY_RELS: ReadonlySet<string> = new Set([LinkRelations.WAS_GENERATED_BY.rel, LinkRelations.WAS_REVISED_BY.rel, LinkRelations.WAS_RESHAPED_BY.rel]);

/** The relations through which a store states what wrote a record, which no caller states or removes: the activities that wrote it, the models that took part in it, and the ids it had before
 *  an update named it anew. */
export const PROVENANCE_RELS: ReadonlySet<string> = new Set([...WRITING_ACTIVITY_RELS, LinkRelations.QUALIFIED_INFLUENCE.rel, LinkRelations.WAS_RENAMED_FROM.rel]);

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
