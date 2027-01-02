/**
 * The Note type: a free-text annotation of any resource, with its schema, its topology and its domain definition. A Note replies
 * to another record through a discourse rel, each a sub-property of `inReplyTo`.
 */
import * as z from "zod";
import { AS_NOTE, OA_ANNOTATION, PROV_ENTITY, STANDING_QUERY_TERMS } from "./vocabularies.js";
import { StatedStatementSchema } from "../steps/domains/statement-value.js";
import { MEDIA_TYPE } from "./media-types.js";
import { declareDomain } from "./declared-at.js";
import type { TRecordType } from "../steps/domains/quad-types.js";
import { ACCESS_BROADEST_FIRST } from "./access-levels.js";
import { OutsideIdentityPart, PersistedVertexSchema, RESOURCE_LABEL } from "./resource-identity.js";
import { ASSERTION_SET_LABEL, HAS_BODY_EDGE, NOTE_DOMAIN, NOTE_LABEL, OWNED_BODY, SEQ_PATH_LABEL, SPECIFIC_RESOURCE_LABEL } from "./record-labels.js";
import { LinkRelations } from "./link-relations.js";
import { MAKER, PROPERTY_HOLDS, type THypermediaTopology, type TTypeLevels } from "./domain-topology.js";

import type { TDomainDefinition } from "./domain-definition.js";

/**
 * The discourse rels. Each speech act is a sub-property of `inReplyTo`.
 * The discourse value is the edge predicate, as in (note, narrate, parent).
 * Writing a discourse edge also writes inReplyTo, which materializes the entailment.
 */
export const DISCOURSE_RELS = ["measure", "narrate", "question", "play", "changeRequest", "grant", "deny", "invoke", "revoke"] as const;
export type TDiscourseRel = (typeof DISCOURSE_RELS)[number];

/** The Note's field that holds the statement a step cell dispatches. */
export const NOTE_STATEMENT_FIELD = "statement";

/**
 * A Note is a free-text annotation attached to any Resource. NOTE_LABEL and NOTE_DOMAIN in `record-labels.ts` name its type
 * and domain.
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
export const NoteSchema = PersistedVertexSchema.extend(OutsideIdentityPart.shape).extend({
	id: z.string(),
	author: z.string(),
	generatedAtTime: z.string(),
	/** The start of the period the note describes, such as a milestone's week or a summarized span. This subject time
	 *  differs from `generatedAtTime`, which holds the time the record was written. Time-placed views such as gantt read it. */
	startedAtTime: z.string().optional(),
	/** The end of the period the note describes. Time-placed views read a note with both `startedAtTime` and this field
	 *  as an interval. A start without an end reads as an instant milestone. */
	endedAtTime: z.string().optional(),
	/** The record of the step that wrote the note, or of the step a step cell last ran, by its id. */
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
	/** The statement a step cell of a thread dispatches, as data with the line it renders as. A step cell holds it, and a prose note
	 *  or a model's turn doesn't. The staleness engine dispatches it again where a write flags the cell stale and it is a read. */
	[NOTE_STATEMENT_FIELD]: StatedStatementSchema.optional(),
});

/** A Note, as its schema reads it. */
export type TNote = z.output<typeof NoteSchema>;

/** A Note as a store reads it. */
export const NoteRecord = { label: NOTE_LABEL, schema: NoteSchema } satisfies TRecordType<z.ZodType>;

/** The field of a Note that holds its text, which its Body holds and which names it. */
export const NOTE_TEXT_FIELD = "body";
/** The Note's edges that aren't a link relation's name: the assertion set its verdict was read under. */
export const NOTE_EDGE = { assuming: "assuming" } as const;

/** The Note's field that names its author (`as:attributedTo`). */
export const NOTE_AUTHOR_FIELD = "author";

/** The Note's topology. It uses existing LinkRelations for every property and doesn't introduce rels. A Note's `body` field
 *  is its Body's text, and its identity gives its id. */
/** The column type of a text field that a read sorts and compares. */
export const TEXT_COLUMN = "TEXT";

/** The media type of the Body that holds a response's context lines, the Note's `sentContext`, one line to a context line. */
export const NOTE_CONTEXT_MEDIA = MEDIA_TYPE.plain;

/** The levels of a Note: any level, which its writer states. A writer whose input doesn't state one states the call's level (`callLevelOf`). */
export const NOTE_LEVELS: TTypeLevels = { type: NOTE_LABEL, levels: ACCESS_BROADEST_FIRST };

export const NOTE_TOPOLOGY: THypermediaTopology = {
	persistedAs: NOTE_LABEL,
	// A note is an ActivityStreams Note, which a federated message is, so a Note another server sends reads as a Note.
	type: AS_NOTE,
	accessLevel: NOTE_LEVELS.levels,
	// A Note carries oa:hasBody and oa:hasTarget in the W3C Web Annotation shape. The class relationship is an
	// RDFS axiom and doesn't make @type multi-valued. A comment is a PROV entity, so PROV-O's disjointness of entities and
	// activities applies to it.
	subClassOf: [OA_ANNOTATION, PROV_ENTITY],
	id: "id",
	// A note that carries a record, as a measure carries its observation, is the one note that carries it. Another note is
	// the one its author wrote with its text in the step that wrote it.
	identity: [{ key: [LinkRelations.ATTACHMENT.rel] }, { key: [LinkRelations.WAS_GENERATED_BY.rel, NOTE_AUTHOR_FIELD, NOTE_TEXT_FIELD] }],
	properties: {
		id: LinkRelations.IDENTIFIER.rel,
		name: LinkRelations.NAME.rel,
		// This instance signs what an actor it hosts writes, so a Note names one as its author only in a call that acts as the actor.
		[NOTE_AUTHOR_FIELD]: { rel: LinkRelations.ATTRIBUTED_TO.rel, holds: PROPERTY_HOLDS.address, signsAs: "served", maker: MAKER.source },
		startedAtTime: LinkRelations.STARTED_AT_TIME.rel,
		endedAtTime: LinkRelations.ENDED_AT_TIME.rel,
		body: { rel: LinkRelations.CONTENT.rel, mediaType: MEDIA_TYPE.markdown },
		sentContext: { rel: LinkRelations.CONTENT.rel, mediaType: NOTE_CONTEXT_MEDIA },
		updated: LinkRelations.UPDATED.rel,
		unverified: LinkRelations.TAG.rel,
		[NOTE_STATEMENT_FIELD]: { rel: LinkRelations.VALUE.rel, iri: STANDING_QUERY_TERMS.statement },
		// The Note another server sent that this note copies, by its ActivityPub id, which a read of a group's Notes compares.
		sameAs: LinkRelations.SAME_AS.rel,
	},
	edges: {
		[HAS_BODY_EDGE]: OWNED_BODY,
		// A step of another host, or one whose record is no longer kept, isn't held.
		seqPath: { rel: LinkRelations.SEQ_PATH.rel, range: SEQ_PATH_LABEL, reference: true },
		// The author as a navigable edge to that agent. A note links to the person, service or model that wrote it
		// and doesn't only name it in a string. The edge reaches any type, since an author is a Principal or a model's
		// record that responds, as the addressee is. The property with the same rel remains because author is a sort
		// and filter column. The store may not hold the author's record, as an external principal's isn't written.
		[LinkRelations.ATTRIBUTED_TO.rel]: { rel: LinkRelations.ATTRIBUTED_TO.rel, range: RESOURCE_LABEL, reference: true, signsAs: "served", maker: MAKER.source },
		// The note's subject: any Resource, such as an entity or another Note in a thread. A note isn't read more widely than its
		// subject, so a confidential note on an unrestricted record writes, and an unrestricted note on a confidential record is refused.
		[LinkRelations.TARGET.rel]: { rel: LinkRelations.TARGET.rel, range: RESOURCE_LABEL, boundsLevel: true },
		// The note's addressee (as:to, the rel an email's recipients carry). A question addresses the agent expected
		// to respond. A response addresses the person who asked. A decision addresses the party that requested it. This
		// edge and attributedTo let a view read a discourse as messages between agents. oa:hasTarget holds the
		// comment's subject.
		// The store may not hold the addressee's record, as an external principal's isn't written.
		[LinkRelations.ADDRESSED_TO.rel]: { rel: LinkRelations.ADDRESSED_TO.rel, range: RESOURCE_LABEL, reference: true, maker: MAKER.source },
		// The group a note is posted in (as:audience), as FEP-1b12 states it of a group's Note. The store may not hold the group's
		// record, as a remote group's isn't written before its Notes.
		[LinkRelations.AUDIENCE.rel]: { rel: LinkRelations.AUDIENCE.rel, range: RESOURCE_LABEL, reference: true, maker: MAKER.source },
		// The collection the note is in, such as its conversation, which a read of the conversation filters notes by.
		[LinkRelations.CONTEXT.rel]: { rel: LinkRelations.CONTEXT.rel, range: RESOURCE_LABEL },
		// The record the note carries: a change request carries the proposal it requests, and a measure carries its
		// observation. The edge is declared so a view can follow it to the carried record. It is a reference, since a key reads
		// it, and an import writes a note with its key before the record it carries.
		[LinkRelations.ATTACHMENT.rel]: { rel: LinkRelations.ATTACHMENT.rel, range: RESOURCE_LABEL, reference: true },
		// The records a conversation's turn used (prov:used): each record its context carried, which an edit flags the turn stale for.
		// The store may not hold one, as a remote record a context named isn't written.
		[LinkRelations.USED.rel]: { rel: LinkRelations.USED.rel, range: RESOURCE_LABEL, reference: true },
		// The collections a note was derived from as a whole (prov:wasDerivedFrom), as a summary of one is, so a record that joins or leaves one flags the note stale. What a note read of one record is `used`.
		[LinkRelations.WAS_DERIVED_FROM.rel]: { rel: LinkRelations.WAS_DERIVED_FROM.rel, range: RESOURCE_LABEL, reference: true },
		// The assertion set whose hypothesis the note's verdict was read under, which the note used (prov:used) in a role of its own. A note isn't read more widely than its set.
		[NOTE_EDGE.assuming]: { rel: LinkRelations.USED.rel, range: ASSERTION_SET_LABEL, boundsLevel: true },
		// A linking annotation's cross-reference: the note points at another SpecificResource (a section) in the source.
		[LinkRelations.LINKS_TO.rel]: { rel: LinkRelations.LINKS_TO.rel, range: SPECIFIC_RESOURCE_LABEL },
		// A reply reaches the record it replies to: a Note of its thread, or the record that starts the thread. The store may
		// not hold it, as a turn whose model failed doesn't write its response, and a reply to that turn holds its thread.
		...Object.fromEntries(DISCOURSE_RELS.map((r) => [r, { rel: r, subPropertyOf: LinkRelations.IN_REPLY_TO.rel, range: RESOURCE_LABEL, reference: true }])),
	},
	// A read of a group's Notes compares the Note another server sent, which a copy names by sameAs.
	sortColumns: { author: TEXT_COLUMN, seqPath: TEXT_COLUMN, sameAs: TEXT_COLUMN },
	// C-DECISION: an edited note keeps its earlier texts. A page that joins the edit of a note's text computes each change another write
	// made of it from those texts, so each page computes the same changes (collab-crdt.md), and a reader reads what an edit replaced.
	keepsRevisions: true,
	// X-DECISION: a note that was sent, as a question was to its model, stays as it was sent, since its response answers those words. Saving an edit of it makes a note that replies where it did.
	forksWhenSent: true,
	nameFrom: NOTE_TEXT_FIELD,
};

/** The Note domain definition. Register it in a stepper's `getConcerns().domains` to expose Note as a graph node. */
export const noteDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "note", plural: "notes" },
	selectors: [NOTE_DOMAIN],
	schema: NoteSchema,
	description: "A note about another record. It links to its subject and to any replies, so a conversation stays attached to its subject.",
	topology: NOTE_TOPOLOGY,
});
