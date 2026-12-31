/**
 * The labels of the record types core declares, and the domain keys that name them. The modules that declare each type's schema
 * and topology read these labels.
 */

/**
 * A free-text annotation attached to any Resource. Notes thread through IN_REPLY_TO.
 * The discourse edge predicate expresses the speech act as a sub-property of inReplyTo and not as the bare
 * superproperty. `note-domain.ts` declares the Note's Zod schema and domain definition.
 */
export const NOTE_LABEL = "Note";
/** Whether records of `label` are notes: notes about another record, which a thread shows as replies. */
export const isNoteType = (label: string): boolean => label === NOTE_LABEL;
export const NOTE_DOMAIN = "note";

/** A conversation: the collection its questions, its responses and the records its turns create state as the one they are in. `conversation/domains/conversation-record.ts` declares it. */
export const CONVERSATION_LABEL = "Conversation";
export const CONVERSATION_RECORD_DOMAIN = "conversation";

/** Web Annotation node labels for the target side of an annotation (a Note anchored inside a source). They are
 *  declared here so the Note topology can carry a `linksTo` edge to a SpecificResource. `web-annotation.ts` declares their
 *  schemas. */
export const SPECIFIC_RESOURCE_LABEL = "SpecificResource";
export const TEXT_QUOTE_SELECTOR_LABEL = "TextQuoteSelector";
export const FRAGMENT_SELECTOR_LABEL = "FragmentSelector";

/** A tag's concept (`skos:Concept`) and the annotation that tags a record with it (`oa:Annotation` motivated by `oa:tagging`).
 *  `taxonomy-domains.ts` declares their schemas and topologies. */
export const CONCEPT_LABEL = "Concept";
export const CONCEPT_DOMAIN = "concept";
export const TAGGING_LABEL = "Tagging";
export const TAGGING_DOMAIN = "tagging";

/** A set of EARL assertions a hypothesis states (`prov:Bundle`), which a Note that records a verdict under it names. `earl.ts` declares it. */
export const ASSERTION_SET_LABEL = "AssertionSet";

/** A reaction to a record: a Like, and an EmojiReact whose content states its emoji. `reaction-domains.ts` declares them. */
export const LIKE_LABEL = "Like";
export const EMOJI_REACT_LABEL = "EmojiReact";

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
 * A Revision is an earlier state of a part of a record whose type keeps its revisions (`THypermediaTopology.keepsRevisions`): the
 * part's fields as the store held them before an edit changed them, naming the part by `revisionOf` (`dcterms:isVersionOf`). Its level is the
 * narrower of the part's levels before and after the edit. A store writes it in the unit of the edit, so an edit and its Revision are written
 * together or not at all.
 */
export const REVISION_LABEL = "Revision";

/** A draft of a Body's text, which several people edit at the same time, and one change of it. `text-draft.ts` declares their schemas. */
export const TEXT_DRAFT_LABEL = "TextDraft";
export const TEXT_DRAFT_UPDATE_LABEL = "TextDraftUpdate";

/**
 * A SeqPath is the hierarchical step identifier reified as a graph node.
 *
 * `featureStep.seqPath: number[]` is the hierarchical id within an actuality feature, such as [0,1,2,10] → "0.1.2.10". Step dispatch
 * emits SeqPath quads on step entry and exit, so any structured emission within a step's context can link back to it
 * through LinkRelations.SEQ_PATH.
 */
export const SEQ_PATH_LABEL = "SeqPath";

/** What an imported document states that another instance did (`outside-activity.ts`). */
export const OUTSIDE_ACTIVITY_LABEL = "OutsideActivity";

/** A model's part in what an instance holds, by the model and the level its turns read at, which each record that a turn of the model wrote links. */
export const INFLUENCE_LABEL = "Influence";

/** A version of a source, by the source's key and its digest: a PROV entity that each feature which read the source at that digest used. */
export const SOURCE_VERSION_LABEL = "SourceVersion";

/** A feature's read of a store key: PROV's qualified usage of the key, which states the feature whose write the read returned. */
export const STORE_READ_LABEL = "StoreRead";

/** The lines a config's backgrounds expand to under its options, by their digest, with the digest of the sources they were read from. */
export const BACKGROUND_LINES_LABEL = "BackgroundLines";

/** The facts graph. Each record is one product of a step, and links the step that produced it. */
export const FACT_LABEL = "facts";

/** The ontology's two types. A Class record describes a declared type, and a Property record describes a link relation. */
export const CLASS_LABEL = "Class";
export const PROPERTY_LABEL = "Property";

/** A registered route as a graph vertex. The web server persists it at mount. Observed requests target it, and the
 *  principal that serves it publishes it. */
export const ENDPOINT_LABEL = "Endpoint";
/** The endpoint classes: a page path of this site, a service path of this site (/rpc, /sse), or another host. */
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
/** The site's own host node's name, by which a claim over the hosts a browser reached names the site whatever its address is. */
export const SITE_NAME = "This site";

export const PRINCIPAL_LABEL = "Principal";
/** The domain selector. It differs from the runtime "principal" key (see lib/principal.ts) to avoid a collision. */
export const PRINCIPAL_DOMAIN = "principal-individual";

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

/** The scenes every deployment has where its types state the terms each reads, by name. A type's `ui.scene` names one as the scene its
 *  records open in. */
export const BUILT_IN_SCENE = { network: "network", actuality: "actuality", tasksGantt: "tasks-gantt", proof: "proof", authority: "authority" } as const;

export const ANNOTATION_NOTE_DOMAIN = "annotation-note";
