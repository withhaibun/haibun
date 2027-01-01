/**
 * The domain definitions of the resources a graph stores, which a stepper registers in `getConcerns().domains`.
 *
 * resources.ts declares their schemas, labels and vocabulary, which both server and page read. A page reads the domains
 * a server registered from the served concern catalog and doesn't import these definitions, so they are kept in a
 * module of their own that page bundles don't include.
 */
import { MAKER } from "./domain-topology.js";
import { MADE_HERE, PART_OF_RECORD, namedByItself } from "./record-identity.js";
import * as z from "zod";
import { HOLDING } from "./holding.js";
import {
	NAMESPACE,
	OA_FRAGMENT_SELECTOR,
	OA_SPECIFIC_RESOURCE,
	OA_TEXT_QUOTE_SELECTOR,
	PROV_ACTIVITY,
	PROV_AGENT,
	PROV_ENTITY,
	SCHEMA_ADDITIONAL_TYPE,
	SCHEMA_ENCODING,
	SEC_CONTROLLER,
} from "./vocabularies.js";
import { fromJsonText } from "./json-text.js";
import {
	Access,
	ACCESS_BROADEST_FIRST,
	ANNOTATION_NOTE_DOMAIN,
	BODY_LABEL,
	BodySchema,
	BODY_DIGEST,
	SOURCE_DIGEST,
	ENDPOINT_LABEL,
	FRAGMENT_SELECTOR_LABEL,
	FragmentSelectorSchema,
	LinkRelations,
	PersistedVertexSchema,
	PRINCIPAL_DOMAIN,
	PRINCIPAL_LABEL,
	PrincipalSchema,
	PROPERTY_HOLDS,
	QuoteAnchorSchema,
	READING_LABEL,
	ReadingSchema,
	REVISION_LABEL,
	RevisionSchema,
	RESOURCE_LABEL,
	SCENE_LABEL,
	SEQ_PATH_LABEL,
	SPECIFIC_RESOURCE_LABEL,
	SpecificResourceSchema,
	TEXT_QUOTE_SELECTOR_LABEL,
	TextQuoteSelectorSchema,
	type TDomainDefinition,
} from "./resources.js";
import { declareDomain } from "./declared-at.js";

const BODY_DOMAIN = "body";
const READING_DOMAIN = "reading";
/** The SQL types of the sort columns the types below declare: a text, and a time. */
const [TEXT_COLUMN, TIME_COLUMN] = ["TEXT", "TIMESTAMPTZ"];
const REVISION_DOMAIN = "revision";

/**
 * The Principal domain definition. Register it in a stepper's `getConcerns().domains` to expose Principal as a graph
 * node. `generatedAtTime` is required because buildConcernCatalog (hypermedia.ts) rejects a persisted domain whose
 * GENERATED_AT_TIME-rel field is optional.
 *
 * `controller` is an edge field: the principal that controls this one, which is itself where no other does. `provenBy` is the record of
 * the registration that proves a person, whose type the deployment declares, so its writer states the record's id and a reference to it.
 *
 * A reader takes `publicKey` and `provenBy` as checked, so the code that makes a key or verifies a registration writes them alone, and any caller that may write the record writes the rest.
 */
export const principalDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "principal", plural: "principals" },
	selectors: [PRINCIPAL_DOMAIN],
	schema: PrincipalSchema,
	// This description defines a DID for a reader because a Principal's identity is a DID. Other descriptions link the
	// word here and don't explain it again.
	description:
		"A person or service that acts in this system: the author of records, notes and decisions. Each is identified by a DID. A DID is a decentralized identifier: a stable web address of its own (written did:…) that anyone can look up to find the keys with which it signs. A central directory doesn't assign these identities. A published identity is unrestricted, and a key that only a confidential record names is confidential.",
	topology: {
		persistedAs: PRINCIPAL_LABEL,
		identity: namedByItself("id"),
		holding: { category: HOLDING.identity, by: "id" },
		type: SEC_CONTROLLER,
		// A Principal is the responsible agent every persisted node is attributed to (prov:wasAttributedTo, range
		// prov:Agent). Declaring sec:Controller a kind of prov:Agent makes that attribution well-formed against the rel's range.
		subClassOf: PROV_AGENT,
		id: "id",
		// A published identity is unrestricted. A key that a confidential record names, such as a confidential capability's controller, is
		// confidential, so a reader who can't read that record can't list the key either.
		accessLevel: [Access.unrestricted, Access.confidential],
		// The kind of agent a Principal is names a PROV class, so the view of a Principal shows it as that class's term.
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			name: LinkRelations.NAME.rel,
			publicKey: { rel: LinkRelations.PUBLIC_KEY.rel, writtenByEngine: true },
			kind: { rel: LinkRelations.ADDITIONAL_TYPE.rel, iri: SCHEMA_ADDITIONAL_TYPE, vocab: NAMESPACE.prov },
		},
		// The key a delegation names acts for the key that signed it, which can be recorded after it, so the edge reaches a reference.
		edges: {
			service: { rel: LinkRelations.SERVICE.rel, range: ENDPOINT_LABEL },
			controller: { rel: LinkRelations.CONTROLLER.rel, range: PRINCIPAL_LABEL, reference: true, maker: MAKER.source },
			provenBy: { rel: LinkRelations.WAS_DERIVED_FROM.rel, range: RESOURCE_LABEL, reference: true, writtenByEngine: true },
			[LinkRelations.ACTED_ON_BEHALF_OF.rel]: { rel: LinkRelations.ACTED_ON_BEHALF_OF.rel, range: PRINCIPAL_LABEL, reference: true, maker: MAKER.source },
		},
		index: { threadEdges: [LinkRelations.ACTED_ON_BEHALF_OF.rel] },
		sortColumns: { name: TEXT_COLUMN, controller: TEXT_COLUMN, kind: TEXT_COLUMN, generatedAtTime: TIME_COLUMN },
	},
});

export const bodyDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "body", plural: "bodies" },
	selectors: [BODY_DOMAIN],
	schema: BodySchema,
	description: "The full content of another record, such as a message's text or a document's data. It is stored beside the record, so large content loads only when opened.",
	topology: {
		persistedAs: BODY_LABEL,
		identity: PART_OF_RECORD,
		plumbing: true,
		// A Body is held at the level of the record that owns it, which can be any level.
		accessLevel: ACCESS_BROADEST_FIRST,
		id: "id",
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			content: LinkRelations.CONTENT.rel,
			mediaType: LinkRelations.MEDIA_TYPE.rel,
			representations: { rel: LinkRelations.TAG.rel, iri: SCHEMA_ENCODING },
			[BODY_DIGEST]: LinkRelations.CONTENT_DIGEST.rel,
		},
		// The declared query surface for the one-path graph-store. Callers can filter or sort Body rows by mediaType,
		// such as "all PDF bodies", or by generatedAtTime.
		sortColumns: { mediaType: TEXT_COLUMN, generatedAtTime: TIME_COLUMN },
	},
});

/**
 * A TextQuoteSelector locates a segment of a source document by quoting it (oa:exact). The text immediately before
 * (oa:prefix) and after (oa:suffix) optionally disambiguates it. The anchor depends on content, so it remains valid
 * after re-import and re-rendering of the source, where byte offsets wouldn't.
 */
const TEXT_QUOTE_SELECTOR_DOMAIN = "text-quote-selector";

/** The edge from an anchor to the reading that states it. */
const STATED_BY_READING = { rel: LinkRelations.WAS_STATED_BY.rel, range: READING_LABEL, reference: true };

export const textQuoteSelectorDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "quote selector", plural: "quote selectors" },
	selectors: [TEXT_QUOTE_SELECTOR_DOMAIN],
	schema: TextQuoteSelectorSchema,
	description: "The quoted text that anchors an annotation at one place inside a document, with optional surrounding text that disambiguates the match.",
	topology: {
		persistedAs: TEXT_QUOTE_SELECTOR_LABEL,
		identity: MADE_HERE,
		plumbing: true,
		// An anchor and its selector are held at the level of the annotation that writes them, which can be any level, as a Note's.
		accessLevel: ACCESS_BROADEST_FIRST,
		type: OA_TEXT_QUOTE_SELECTOR,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, exact: LinkRelations.EXACT.rel, prefix: LinkRelations.PREFIX.rel, suffix: LinkRelations.SUFFIX.rel },
		// The reading that states the selector, which a later reading of the same text retracts.
		edges: { wasStatedBy: STATED_BY_READING },
		// The quote is the labelling property and isn't mapped to CONTENT.rel. The selector doesn't have content, and
		// stating the quote as its content would serialize a false statement.
		displayLabel: "exact",
		sortColumns: { exact: TEXT_COLUMN },
	},
});

const FRAGMENT_SELECTOR_DOMAIN = "fragment-selector";

export const fragmentSelectorDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "fragment selector", plural: "fragment selectors" },
	selectors: [FRAGMENT_SELECTOR_DOMAIN],
	schema: FragmentSelectorSchema,
	description: "The fragment of a document's or media's address that locates a part of it: a PDF's page, a span of audio or video, a region of an image.",
	topology: {
		persistedAs: FRAGMENT_SELECTOR_LABEL,
		identity: MADE_HERE,
		plumbing: true,
		// An anchor and its selector are held at the level of the annotation that writes them, which can be any level, as a Note's.
		accessLevel: ACCESS_BROADEST_FIRST,
		type: OA_FRAGMENT_SELECTOR,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, value: LinkRelations.VALUE.rel, conformsTo: { rel: LinkRelations.CONFORMS_TO.rel, holds: PROPERTY_HOLDS.address } },
		edges: { wasStatedBy: STATED_BY_READING },
		displayLabel: "value",
		sortColumns: { value: TEXT_COLUMN },
	},
});

const SPECIFIC_RESOURCE_DOMAIN = "specific-resource";

export const specificResourceDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "specific resource", plural: "specific resources" },
	selectors: [SPECIFIC_RESOURCE_DOMAIN],
	schema: SpecificResourceSchema,
	description: "A place inside a document: the document and the selection that locates the place. A note can point at one passage instead of the whole document.",
	topology: {
		persistedAs: SPECIFIC_RESOURCE_LABEL,
		identity: MADE_HERE,
		// An anchor and its selector are held at the level of the annotation that writes them, which can be any level, as a Note's.
		accessLevel: ACCESS_BROADEST_FIRST,
		type: OA_SPECIFIC_RESOURCE,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, label: LinkRelations.LABEL.rel, [SOURCE_DIGEST]: LinkRelations.SOURCE_DIGEST.rel },
		edges: {
			// An anchor quotes the text of a Body the store holds, whose digest it states. It isn't read more widely than the Body, which
			// its record's level holds, so the store bounds an annotation's passage by the record it quotes.
			hasSource: { rel: LinkRelations.HAS_SOURCE.rel, range: BODY_LABEL, boundsLevel: true },
			hasSelector: { rel: LinkRelations.HAS_SELECTOR.rel, range: [TEXT_QUOTE_SELECTOR_LABEL, FRAGMENT_SELECTOR_LABEL], owns: true },
			wasStatedBy: STATED_BY_READING,
		},
		// Titled through its selector where the individual doesn't carry an rdfs:label.
		displayLabel: "hasSelector",
	},
});

export const readingDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "reading", plural: "readings" },
	selectors: [READING_DOMAIN],
	schema: ReadingSchema,
	description: "One reading of a text that turned its links into facts. It records the text that was read and the step that read it, so every fact can be traced to its source.",
	topology: {
		persistedAs: READING_LABEL,
		identity: MADE_HERE,
		displayLabel: LinkRelations.USED.rel,
		accessLevel: Access.confidential,
		instrumentation: true,
		type: PROV_ACTIVITY,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, stated: LinkRelations.STATED.rel },
		// The step that read the text may not have written a record, as a read step doesn't.
		edges: { used: { rel: LinkRelations.USED.rel, range: RESOURCE_LABEL }, seqPath: { rel: LinkRelations.SEQ_PATH.rel, range: SEQ_PATH_LABEL, reference: true } },
		sortColumns: { generatedAtTime: TIME_COLUMN },
	},
});

export const revisionDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "revision", plural: "revisions" },
	selectors: [REVISION_DOMAIN],
	schema: RevisionSchema,
	description: "An earlier state of a record that was edited, stored where the record's type stores its revisions. It links to the record it is an earlier state of.",
	topology: {
		persistedAs: REVISION_LABEL,
		identity: MADE_HERE,
		displayLabel: LinkRelations.REVISION_OF.rel,
		// A Revision is written at the level its part was read at, or at the part's new level where fewer readers read it.
		accessLevel: ACCESS_BROADEST_FIRST,
		type: PROV_ENTITY,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, fields: LinkRelations.VALUE.rel },
		// The record whose earlier state a Revision keeps. A reference, since a Revision of a Body names a part its record owns.
		edges: { [LinkRelations.REVISION_OF.rel]: { rel: LinkRelations.REVISION_OF.rel, range: RESOURCE_LABEL, reference: true, dependent: true } },
		sortColumns: { generatedAtTime: TIME_COLUMN },
	},
});

const SCENE_DOMAIN = "scene";

const SceneSchema = PersistedVertexSchema.extend({
	id: z.string().describe("The scene's name. A reader selects the scene by this name, and a link to the scene names it."),
	generatedAtTime: z.string(),
	/** The views' options as JSON, keyed by element tag: `{"shu-polymorphic-graph-view": {…}}`. The graph treats them as opaque, and each view validates its own options on apply. */
	state: z.string(),
});
export type TScene = z.infer<typeof SceneSchema>;

export const sceneDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "scene", plural: "scenes" },
	selectors: [SCENE_DOMAIN],
	schema: fromJsonText(SceneSchema),
	description: "A named way of looking at the graph: which kinds are shown, how they are laid out, and when. It is saved so a reader can reopen it and link it.",
	topology: {
		persistedAs: SCENE_LABEL,
		identity: MADE_HERE,
		accessLevel: Access.confidential,
		id: "id",
		// Its id is its name.
		displayLabel: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, state: LinkRelations.SCHEMA_OBJECT.rel },
		sortColumns: { generatedAtTime: TIME_COLUMN },
	},
});

/** The passage of a record an annotation quotes, and the Body its writer showed, where it showed one. */
const AnnotatedPassageSchema = z.object({
	label: z.string().describe("The persisted type of the annotated individual."),
	id: z.string().describe("The annotated individual's id."),
	exact: z.string(),
	prefix: z.string().optional(),
	suffix: z.string().optional(),
	quoted: z
		.object({ id: z.string(), digest: z.string() })
		.optional()
		.describe(
			"The Body the writer showed, with its digest as it showed it, which the store compares with the Body it holds. A note written by reference reads the Body the store holds.",
		),
});

/** A note on a passage: its text, the period it describes, the passages it cross-references and the audience that reads it. */
const PassageNoteSchema = AnnotatedPassageSchema.extend({
	text: z.string().describe("The note's body."),
	at: z
		.string()
		.optional()
		.describe(
			"The start (ISO) of the period the note describes, such as a milestone's week. It is stored as startedAtTime, so time-placed views place the note there. The record's own generatedAtTime holds the write time.",
		),
	until: z
		.string()
		.optional()
		.describe("The end (ISO) of the period the note describes, stored as endedAtTime. Time-placed views read a note with `at` and `until` as an interval."),
	links: z.array(QuoteAnchorSchema).optional().describe("Further passages in the same document that this note cross-references. Each renders as a followable link."),
	audience: z
		.string()
		.optional()
		.describe(
			"The audience, such as a group, the note is posted in: the one the annotated record is posted in, so the note reaches that audience's readers as a reply in it. A note that doesn't state one stays with its author.",
		),
});

/** A tag of a passage: the concept that tags it, which the store holds. */
export const PassageTaggingSchema = AnnotatedPassageSchema.extend({
	concept: z.string().min(1).describe("The id of the Concept that tags the passage, which the store holds."),
}).strict();

// U-DECISION: a passage tagging is the annotate act's value with a concept in place of a note's text, since a W3C Web Annotation's body is a
// note's text, or a concept where the annotation is motivated by tagging. The anchor of a passage states the digest of the Body that quotes
// it, which a waypoint's lines don't compute, so the one act that anchors a passage writes both.
const AnnotationNoteSchema = z
	.union([PassageNoteSchema, PassageTaggingSchema])
	.describe(
		"The full shape of one W3C Web Annotation: the anchored passage, and a note with its time and any cross-referenced passages, or a concept that tags the passage. Each prose annotate form binds a part of this shape, and this composite carries all of it.",
	);
type TAnnotationNote = z.infer<typeof AnnotationNoteSchema>;
declare module "./domains.js" {
	interface DomainTypes {
		[ANNOTATION_NOTE_DOMAIN]: TAnnotationNote;
	}
	interface DomainInputTypes {
		[ANNOTATION_NOTE_DOMAIN]: z.input<typeof AnnotationNoteSchema>;
	}
}
export const annotationNoteDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [ANNOTATION_NOTE_DOMAIN],
	schema: fromJsonText(AnnotationNoteSchema),
	description: "A complete annotation act as one value: the passage, and a note with its time and cross-reference links, or a concept that tags the passage.",
});
