/**
 * The vocabularies haibun names, each once: its namespace by its prefix, and the terms code names by their IRIs. A derivation
 * that writes or reads RDF names a term through these, with N3.js's DataFactory where it builds RDF/JS terms, so an IRI isn't
 * written out where it is used.
 */

/** The namespace of each vocabulary, by its prefix. */
export const NAMESPACE = {
	rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
	rdfs: "http://www.w3.org/2000/01/rdf-schema#",
	owl: "http://www.w3.org/2002/07/owl#",
	xsd: "http://www.w3.org/2001/XMLSchema#",
	sec: "https://w3id.org/security#",
	odrl: "http://www.w3.org/ns/odrl/2/",
	cred: "https://www.w3.org/2018/credentials#",
	log: "http://www.w3.org/2000/10/swap/log#",
	math: "http://www.w3.org/2000/10/swap/math#",
	list: "http://www.w3.org/2000/10/swap/list#",
	string: "http://www.w3.org/2000/10/swap/string#",
	r: "http://www.w3.org/2000/10/swap/reason#",
	as: "https://www.w3.org/ns/activitystreams#",
	foaf: "http://xmlns.com/foaf/0.1/",
	dcterms: "http://purl.org/dc/terms/",
	/** The Dublin Core elements, whose properties take a literal where the terms of the same names are for resources. */
	dc: "http://purl.org/dc/elements/1.1/",
	/** OWL-Time, whose interval relations state an order in time, such as a task that starts after another ends. */
	time: "http://www.w3.org/2006/time#",
	prov: "http://www.w3.org/ns/prov#",
	http: "http://www.w3.org/2011/http#",
	didv: "https://www.w3.org/ns/did#",
	sosa: "http://www.w3.org/ns/sosa/",
	schema: "https://schema.org/",
	oa: "http://www.w3.org/ns/oa#",
	ldp: "http://www.w3.org/ns/ldp#",
	skos: "http://www.w3.org/2004/02/skos/core#",
	cito: "http://purl.org/spar/cito/",
	earl: "http://www.w3.org/ns/earl#",
	ptr: "http://www.w3.org/2009/pointers#",
	otel: "https://opentelemetry.io/schemas/",
	sh: "http://www.w3.org/ns/shacl#",
	/** The XHTML vocabulary, whose terms name the link relations IANA registers, `next` among them. */
	xhv: "http://www.w3.org/1999/xhtml/vocab#",
	/** The link relations IANA registers, each under the address RFC 8288 (appendix A.2) gives a registered relation. */
	iana: "http://www.iana.org/assignments/relation/",
	/** LitePub's extensions of ActivityStreams, which Pleroma and Misskey state: an emoji reaction among them. */
	litepub: "http://litepub.social/ns#",
	/** shu's vocabulary: the views and page controls of haibun's page, each a concern a page states as `data-concern`. */
	shu: "https://withhaibun.github.io/ns/shu#",
	/** The UN Transparency Protocol's vocabulary, which UN/CEFACT publishes: its credential types and the classes their subjects state. */
	untp: "https://vocabulary.uncefact.org/untp/",
	/** The RDF Calendar vocabulary (W3C Interest Group Note), which names the properties of iCalendar (RFC 5545). */
	ical: "http://www.w3.org/2002/12/cal/icaltzd#",
	/** The W3C Basic Geo (WGS84 lat/long) vocabulary, whose `geo:lat` and `geo:long` normalize into `schema:latitude` and `schema:longitude`. */
	geo: "http://www.w3.org/2003/01/geo/wgs84_pos#",
	/** OGC GeoSPARQL, whose `geosparql:asWKT` states a geometry in Well-Known Text. */
	geosparql: "http://www.opengis.net/ont/geosparql#",
} as const;

/** haibun's own URNs: the principals and assertors it names, and the namespace of each kind of term it coins, which a rule's proof and a
 *  record name an individual, a relation, a field, a check and a test by. */
export const HAIBUN_URN = {
	namespace: "urn:haibun:",
	actuality: "urn:haibun:actuality",
	reasoner: "urn:haibun:reasoner",
	stalenessEngine: "urn:haibun:staleness-engine",
	deployment: "urn:haibun:deployment",
	individual: "urn:haibun:individual:",
	relation: "urn:haibun:relation:",
	field: "urn:haibun:field:",
	check: "urn:haibun:check:",
	test: "urn:haibun:test:",
	/** A goal as a test criterion, by its domain: a goal is computed from the loaded steps, so no record is stored under its address. */
} as const;
/** The namespace of N3's built-ins, `log:`, `math:`, `string:` and `r:`, which a rule reads and a record doesn't state. */
export const N3_BUILT_INS = "http://www.w3.org/2000/10/swap/";
/** The Web Annotation Data Model's JSON-LD context. */
export const WEB_ANNOTATION_CONTEXT = "http://www.w3.org/ns/anno.jsonld";
/** Each IRI this module declares that another module writes only through its constant: the namespaces above, with the vocabularies'. */
export const COINED_IRI_ROOTS: readonly string[] = [...Object.values(NAMESPACE), HAIBUN_URN.namespace, N3_BUILT_INS, WEB_ANNOTATION_CONTEXT];

/** A compact IRI: a prefix, then a local name, and not an absolute IRI's scheme and authority. */
const COMPACT_IRI = /^([A-Za-z][\w-]*):(?!\/\/)(.+)$/;

/** The IRI the compact IRI `compact` stands for where `namespaces` binds its prefix, else undefined. */
export function expandedIri(compact: string, namespaces: Readonly<Record<string, string>> = NAMESPACE): string | undefined {
	const [, prefix, local] = COMPACT_IRI.exec(compact) ?? [];
	const namespace = prefix === undefined ? undefined : namespaces[prefix];
	return namespace === undefined || local === undefined ? undefined : `${namespace}${local}`;
}

/** The namespace that schema.org's terms also have by the `http` scheme, which names the same terms (https://schema.org/docs/faq.html#19). */
const SCHEMA_HTTP = NAMESPACE.schema.replace("https:", "http:");

/** Returns the one IRI that compares `term` with another: a compact IRI expanded through `namespaces`, and a schema.org term by its `https` namespace. */
export function comparableIri(term: string, namespaces: Readonly<Record<string, string>> = NAMESPACE): string {
	const iri = expandedIri(term, namespaces) ?? term;
	return iri.startsWith(SCHEMA_HTTP) ? `${NAMESPACE.schema}${iri.slice(SCHEMA_HTTP.length)}` : iri;
}

/** A vocabulary by its prefix and the namespace the prefix binds, under which a module declares its terms. */
export type TVocabularyBinding = { readonly prefix: string; readonly namespace: string };
/** shu's vocabulary, under which shu declares its page targets. */
export const SHU_VOCABULARY: TVocabularyBinding = { prefix: "shu", namespace: NAMESPACE.shu };

/** The IRI of each of a vocabulary's terms, by its local name. A vocabulary is named by its prefix, so a call reads only
 *  its arguments and a bundle leaves out each vocabulary its code doesn't read. */
const termsIn = <T extends string>(prefix: keyof typeof NAMESPACE, names: readonly T[]): Readonly<Record<T, string>> =>
	Object.fromEntries(names.map((name) => [name, `${NAMESPACE[prefix]}${name}`])) as Record<T, string>;

export const RDF = /* @__PURE__ */ termsIn("rdf", ["type", "Property", "subject", "predicate", "object", "first", "rest", "nil", "JSON", "value"]);
export const RDFS = /* @__PURE__ */ termsIn("rdfs", ["Class", "subClassOf", "subPropertyOf", "domain", "range", "label", "comment", "isDefinedBy"]);
/** PROV-O's terms that a control is named by. */
export const PROV = /* @__PURE__ */ termsIn("prov", ["generatedAtTime", "wasGeneratedBy"]);
/** shu's terms that name what its controls choose. */
export const SHU_TERMS = /* @__PURE__ */ termsIn("shu", ["TypeGroup", "recordsPerClass", "showOnly"]);
/** The specification of N-Quads, the serialization of the RDF quads a graph holds. */
export const N_QUADS = "https://www.w3.org/TR/n-quads/" as const;
export const OWL = /* @__PURE__ */ termsIn("owl", [
	"Class",
	"ObjectProperty",
	"unionOf",
	"sameAs",
	"equivalentProperty",
	"disjointWith",
	"InverseFunctionalProperty",
	"Axiom",
	"annotatedSource",
	"annotatedProperty",
	"annotatedTarget",
]);
/** The SHACL terms a type's generated shape states. */
export const SH = /* @__PURE__ */ termsIn("sh", [
	"NodeShape",
	"PropertyShape",
	"targetClass",
	"closed",
	"ignoredProperties",
	"property",
	"path",
	"datatype",
	"nodeKind",
	"IRI",
	"Literal",
	"IRIOrLiteral",
	"minCount",
	"maxCount",
	"in",
	"pattern",
	"minLength",
	"maxLength",
	"minInclusive",
	"maxInclusive",
	"description",
]);
export const XSD = /* @__PURE__ */ termsIn("xsd", ["string", "dateTime", "date", "integer", "decimal", "double", "boolean"]);
export const LOG = /* @__PURE__ */ termsIn("log", ["includes", "notIncludes", "implies", "equalTo"]);
export const MATH = /* @__PURE__ */ termsIn("math", ["greaterThan", "lessThan", "notLessThan", "notGreaterThan", "sum", "difference"]);
/** The link relations a statement's value term names: `next`, the member after a value in its series. */
export const XHV = /* @__PURE__ */ termsIn("xhv", ["next"]);
export const STRING = /* @__PURE__ */ termsIn("string", [
	"matches",
	"scrape",
	"startsWith",
	"endsWith",
	"concatenation",
	"greaterThan",
	"lessThan",
	"notLessThan",
	"notGreaterThan",
]);
/** The N3 proof vocabulary, which EYE writes where it explains what it derived. */
export const REASON = /* @__PURE__ */ termsIn("r", ["Proof", "Inference", "Extraction", "gives", "evidence", "rule", "component", "because", "source"]);
/** ZCAP-LD's terms, as a capability's JSON-LD expands them. */
export const SEC = /* @__PURE__ */ termsIn("sec", ["allowedAction", "invocationTarget", "controller", "expiration", "parentCapability"]);
/** ODRL 2.2's terms a capability's meaning reads. */
export const ODRL = /* @__PURE__ */ termsIn("odrl", ["action", "target", "assignee", "assigner", "constraint", "leftOperand", "operator", "rightOperand", "lt", "dateTime"]);
/** EARL 1.0's classes and properties a proof's N3 export states. An outcome's IRI is its name in EARL's namespace. */
export const EARL = /* @__PURE__ */ termsIn("earl", ["Assertion", "TestResult", "TestCase", "TestRequirement", "test", "result", "outcome", "passed", "failed"]);
/** The Dublin Core and schema.org terms a requirement's parts are stated by, the test it conforms to and the requirement it is part of, with the term
 *  that states the types a property is of, the term that states where a file is served and the term that states what an edit replaces. */
export const DCTERMS = /* @__PURE__ */ termsIn("dcterms", ["conformsTo"]);
export const SCHEMA = /* @__PURE__ */ termsIn("schema", ["contentUrl", "isPartOf", "domainIncludes", "replacee"]);
/** The terms of iCalendar that schema.org doesn't name: an event's revision number (RFC 5545 §3.8.7.4). */
export const ICAL = /* @__PURE__ */ termsIn("ical", ["uid", "recurrenceId", "sequence"]);

/** The namespace of the predicate a statement's functor names: the registry's predicate of the step or the waypoint that proves it. */
export const PREDICATE_NAMESPACE = "urn:haibun:predicate:";
/** The namespace of the operator of a comparison a statement states, by the operator's name. */
export const COMPARISON_NAMESPACE = "urn:haibun:comparison:";
/** The namespace of a waypoint as an EARL test case, by its outcome, which every config that reaches the waypoint names alike. */
export const WAYPOINT_NAMESPACE = "urn:haibun:waypoint:";
/** The namespace of a watched statement as an EARL test case, by the id of its standing query, which no waypoint's, claim's or quorum's
 *  test case shares. */
export const WATCHED_NAMESPACE = "urn:haibun:watched:";
/** The namespace of a claim as an EARL test case, by its type and the digest of the values of its claim key, which every record that
 *  states the same claim names alike. */
export const CLAIM_NAMESPACE = "urn:haibun:claim:";
/** The namespace of a record's quorum as an EARL test case, by the record's typed CURIE, against which each principal that requests or
 *  grants the record attests. */
export const QUORUM_NAMESPACE = "urn:haibun:quorum:";
/** The terms of a proof as N3 that EARL doesn't name: a value an assertion's statement was proved under, and the name of the variable or argument it binds. */
export const PROOF_TERMS = { binding: "urn:haibun:proof#binding", argument: "urn:haibun:proof#argument" } as const;

/** The specification of the capabilities by which an instance states authority. */
const ZCAP_SPEC = "https://w3c-ccg.github.io/zcap-spec/latest/";
/** The specification of the Dublin Core terms. */
const DCMI_TERMS = "https://www.dublincore.org/specifications/dublin-core/dcmi-terms/";
/** The specification of N3, whose Community Group publishes it. */
const N3_SPEC = "https://w3c-cg.github.io/N3/spec/";
/** The page a person reads a term on, by the prefix of each vocabulary whose namespace serves data that a browser downloads or shows as code, or a page without the term's own place. */
const TERM_PAGE: Partial<Record<keyof typeof NAMESPACE, (name: string) => string>> = {
	rdf: (name) => `https://www.w3.org/TR/rdf-schema/#ch_${name.toLowerCase()}`,
	rdfs: (name) => `https://www.w3.org/TR/rdf-schema/#ch_${name.toLowerCase()}`,
	oa: (name) => `https://www.w3.org/TR/annotation-vocab/#${name.toLowerCase()}`,
	earl: (name) => `https://www.w3.org/TR/EARL10-Schema/#${name}`,
	log: () => `${N3_SPEC}#n3rules`,
	r: () => `${N3_SPEC}#n3rulechaining`,
	xsd: (name) => `https://www.w3.org/TR/xmlschema11-2/#${/^(m|p)/.test(name) ? "rf-" : ""}${name}`,
	owl: (name) => `https://www.w3.org/TR/owl-ref/#${name}-def`,
	time: (name) => `https://www.w3.org/TR/owl-time/#time:${name}`,
	http: (name) => `https://www.w3.org/TR/HTTP-in-RDF10/#${name}Class`,
	ptr: (name) => `https://www.w3.org/TR/Pointers-in-RDF10/#${name}`,
	geo: () => "https://www.w3.org/2003/01/geo/",
	dcterms: (name) => `${DCMI_TERMS}#${name}`,
	dc: (name) => `${DCMI_TERMS}#elements11-${name}`,
	// LitePub's own host no longer serves its vocabulary, and the Fediverse Enhancement Proposal that describes the reaction names its IRI.
	litepub: () => "https://w3id.org/fep/c0e0",
	iana: () => "https://www.iana.org/assignments/link-relations/link-relations.xhtml",
	// The context that the Authorization Capabilities specification publishes names these two under the security namespace, whose page doesn't list them.
	sec: (name) => (name === "capability" ? `${ZCAP_SPEC}#invocation` : name === "parentCapability" ? `${ZCAP_SPEC}#delegated-capability` : `${NAMESPACE.sec}${name}`),
};
const PAGED_NAMESPACES = Object.entries(TERM_PAGE).map(([prefix, page]) => ({ namespace: NAMESPACE[prefix as keyof typeof NAMESPACE], page }));

/** Returns the address at which a person reads what the term `iri` means: the page of its specification where its namespace serves none, and else the IRI itself. An IRI names the term in data,
 *  and this address is for a link alone. */
export function termPage(iri: string): string {
	const paged = PAGED_NAMESPACES.find(({ namespace }) => iri.startsWith(namespace));
	return paged === undefined ? iri : paged.page(iri.slice(paged.namespace.length));
}

/** The compact IRIs served JSON-LD names, `prefix:name`, each a const of its own, so a bundle holds only those its code reads,
 *  each once. */
export const RDF_STATEMENT = "rdf:Statement" as const;
export const RDF_PROPERTY = "rdf:Property" as const;
export const RDF_SUBJECT = "rdf:subject" as const;
export const RDF_PREDICATE = "rdf:predicate" as const;
export const RDF_OBJECT = "rdf:object" as const;
export const RDFS_CLASS = "rdfs:Class" as const;
export const RDFS_RESOURCE = "rdfs:Resource" as const;
/** The terms of N3's reasoning: a rule read from what holds, a rule read from what is wanted, and what a reasoner states of how it derived a statement. */
export const LOG_IMPLIES = "log:implies" as const;
export const LOG_IMPLIED_BY = "log:impliedBy" as const;
export const R_PROOF = "r:Proof" as const;
export const R_INFERENCE = "r:Inference" as const;
/** A set of values, which a registered domain is. */
export const RDFS_DATATYPE = "rdfs:Datatype" as const;
/** The `@type` a JSON-LD term definition states for a field whose value is a JSON literal, `rdf:JSON` in RDF. */
export const JSON_LD_JSON = "@json" as const;
export const XSD_STRING = "xsd:string" as const;
export const XSD_INTEGER = "xsd:integer" as const;
export const XSD_DECIMAL = "xsd:decimal" as const;
export const XSD_DOUBLE = "xsd:double" as const;
export const XSD_BOOLEAN = "xsd:boolean" as const;
export const XSD_DATE = "xsd:date" as const;
export const XSD_DATE_TIME = "xsd:dateTime" as const;
export const PROV_ACTIVITY = "prov:Activity" as const;
export const PROV_AGENT = "prov:Agent" as const;
/** An agent that is a person, which PROV names among its kinds of agent. */
export const PROV_PERSON = "prov:Person" as const;
/** An agent that is running software, which PROV names among its kinds of agent. */
export const PROV_SOFTWARE_AGENT = "prov:SoftwareAgent" as const;
/** An agent's authority given to another to act on its behalf. */
export const PROV_DELEGATION = "prov:Delegation" as const;
export const PROV_ENTITY = "prov:Entity" as const;
/** A named set of provenance descriptions, which an assertion set of a hypothesis is. */
export const PROV_BUNDLE = "prov:Bundle" as const;
export const PROV_PLAN = "prov:Plan" as const;
export const FOAF_DOCUMENT = "foaf:Document" as const;
/** A mailbox, which FOAF declares an inverse functional property: two agents with one mailbox are one agent. */
export const FOAF_MBOX = "foaf:mbox" as const;
export const SOSA_OBSERVATION = "sosa:Observation" as const;
export const AS_ACTOR = "as:actor" as const;
/** The superclass of each of ActivityStreams' activities. */
export const AS_ACTIVITY = "as:Activity" as const;
export const AS_APPLICATION = "as:Application" as const;
export const AS_ATTACHMENT = "as:attachment" as const;
export const AS_ATTRIBUTED_TO = "as:attributedTo" as const;
export const AS_AUDIENCE = "as:audience" as const;
export const AS_COLLECTION = "as:Collection" as const;
export const AS_CONTENT = "as:content" as const;
export const AS_CONTEXT = "as:context" as const;
export const AS_DOCUMENT = "as:Document" as const;
/** An activity by which its actor follows its object, once an Accept of it arrives. */
export const AS_FOLLOW = "as:Follow" as const;
/** An activity by which its actor shares its object with the actor's followers, which Mastodon shows as a boost. */
export const AS_ANNOUNCE = "as:Announce" as const;
/** An activity by which its actor likes its object, which Mastodon shows as a favourite. */
export const AS_LIKE = "as:Like" as const;
/** An activity by which its actor reacts to its object with an emoji, which its `content` states. */
export const LITEPUB_EMOJI_REACT = "litepub:EmojiReact" as const;
export const AS_GROUP = "as:Group" as const;
/** A hashtag an object states in its `tag`, which Mastodon's context binds and Fediverse servers index by its name. */
export const AS_HASHTAG = "as:Hashtag" as const;
export const AS_IN_REPLY_TO = "as:inReplyTo" as const;
/** An offer to join a group, which its invitee redeems. */
export const AS_INVITE = "as:Invite" as const;
export const AS_OFFER = "as:Offer" as const;
/** An activity by which its actor joins its object, a group. */
export const AS_JOIN = "as:Join" as const;
export const AS_MEDIA_TYPE = "as:mediaType" as const;
export const AS_NAME = "as:name" as const;
export const AS_NOTE = "as:Note" as const;
export const AS_OBJECT = "as:object" as const;
export const AS_PERSON = "as:Person" as const;
export const AS_ORGANIZATION = "as:Organization" as const;
export const AS_ORDERED_COLLECTION = "as:OrderedCollection" as const;
export const AS_PAGE = "as:Page" as const;
export const AS_PREFERRED_USERNAME = "as:preferredUsername" as const;
/** The Public collection by its full IRI, as an activity addresses it in `to` or `cc`. */
export const AS_PUBLIC_COLLECTION = `${NAMESPACE.as}Public` as const;
export const AS_PUBLISHED = "as:published" as const;
/** A relationship between two actors, such as a member of a group. */
export const AS_RELATIONSHIP = "as:Relationship" as const;
export const AS_SERVICE = "as:Service" as const;
/** The inbox an actor's server receives each activity at for each of its actors (ActivityPub, section 7.1.3), which an actor states in its endpoints. */
export const AS_SHARED_INBOX = "as:sharedInbox" as const;
export const AS_TAG = "as:tag" as const;
export const AS_TARGET = "as:target" as const;
export const AS_TO = "as:to" as const;
export const AS_UPDATED = "as:updated" as const;
export const AS_URL = "as:url" as const;
/** The inbox of an ActivityPub actor, where other actors deliver activities to it. */
export const LDP_INBOX = "ldp:inbox" as const;
/** The relation of a resource to a document that states the constraints on its content (Linked Data Platform 1.0, section 4.2.1.6). */
export const LDP_CONSTRAINED_BY = `${NAMESPACE.ldp}constrainedBy` as const;
/** The compact term of an actor's inbox under the ActivityStreams 2.0 context (ActivityPub, section 5.1), the field an actor's
 *  document and a record of a delivery state. */
export const AS_INBOX = "inbox" as const;
export const CITO_CITES = "cito:cites" as const;
export const CITO_CITES_AS_EVIDENCE = "cito:citesAsEvidence" as const;
export const CRED_CREDENTIAL_STATUS = "cred:credentialStatus" as const;
export const CRED_CREDENTIAL_SUBJECT = "cred:credentialSubject" as const;
export const CRED_HOLDER = "cred:holder" as const;
export const CRED_ISSUER = "cred:issuer" as const;
export const CRED_VALID_FROM = "cred:validFrom" as const;
export const CRED_VALID_UNTIL = "cred:validUntil" as const;
export const CRED_VERIFIABLE_CREDENTIAL = "cred:VerifiableCredential" as const;
export const CRED_VERIFIABLE_CREDENTIAL_PROPERTY = "cred:verifiableCredential" as const;
export const CRED_VERIFIABLE_PRESENTATION = "cred:VerifiablePresentation" as const;
/** What a resource is derived from, as text or as a resource (https://www.dublincore.org/specifications/dublin-core/dcmi-terms/elements11/source/). */
export const DC_SOURCE = "dc:source" as const;
export const DCTERMS_CONFORMS_TO = "dcterms:conformsTo" as const;
export const DCTERMS_DESCRIPTION = "dcterms:description" as const;
export const DCTERMS_IDENTIFIER = "dcterms:identifier" as const;
export const DCTERMS_REFERENCES = "dcterms:references" as const;
export const DCTERMS_REPLACES = "dcterms:replaces" as const;
export const DCTERMS_IS_VERSION_OF = "dcterms:isVersionOf" as const;
export const DCTERMS_REQUIRES = "dcterms:requires" as const;
/** OWL-Time's interval, a span of time with a beginning and an end (https://www.w3.org/TR/owl-time/#time:Interval). */
export const TIME_INTERVAL = "time:Interval" as const;
/** OWL-Time's `intervalAfter`: the subject's interval begins after the object's ends (https://www.w3.org/TR/owl-time/#time:intervalAfter). */
export const TIME_INTERVAL_AFTER = "time:intervalAfter" as const;
export const EARL_ASSERTED_BY = "earl:assertedBy" as const;
export const EARL_ASSERTION = "earl:Assertion" as const;
export const EARL_ASSERTOR = "earl:Assertor" as const;
export const EARL_INFO = "earl:info" as const;
export const EARL_MODE_PROPERTY = "earl:mode" as const;
export const EARL_OUTCOME_PROPERTY = "earl:outcome" as const;
export const EARL_POINTER = "earl:pointer" as const;
export const EARL_RESULT = "earl:result" as const;
export const EARL_SUBJECT = "earl:subject" as const;
export const EARL_TEST = "earl:test" as const;
export const EARL_TEST_CASE = "earl:TestCase" as const;
/** EARL's root of what is tested: a testable statement, which a test case and a test requirement each are. */
export const EARL_TEST_CRITERION = "earl:TestCriterion" as const;
/** EARL's requirement that is tested by one or more sub-tests, which a type states as its superclass. */
export const EARL_TEST_REQUIREMENT = "earl:TestRequirement" as const;
export const EARL_TEST_RESULT = "earl:TestResult" as const;
export const EARL_TEST_SUBJECT = "earl:TestSubject" as const;
export const PTR_POINTER = "ptr:Pointer" as const;
export const PTR_EXPRESSION = "ptr:expression" as const;
export const FOAF_AGENT = "foaf:Agent" as const;
export const FOAF_PERSON = "foaf:Person" as const;
export const HTTP_REQUEST = "http:Request" as const;
export const OA_ANNOTATION = "oa:Annotation" as const;
export const OA_EXACT = "oa:exact" as const;
export const OA_FRAGMENT_SELECTOR = "oa:FragmentSelector" as const;
export const OA_HAS_BODY = "oa:hasBody" as const;
export const OA_HAS_SELECTOR = "oa:hasSelector" as const;
export const OA_HAS_SOURCE = "oa:hasSource" as const;
export const OA_HAS_TARGET = "oa:hasTarget" as const;
export const OA_MOTIVATED_BY = "oa:motivatedBy" as const;
export const OA_PREFIX = "oa:prefix" as const;
export const OA_SPECIFIC_RESOURCE = "oa:SpecificResource" as const;
export const OA_SUFFIX = "oa:suffix" as const;
export const OA_TAGGING = "oa:tagging" as const;
export const OA_TEXT_QUOTE_SELECTOR = "oa:TextQuoteSelector" as const;
export const OWL_DISJOINT_WITH = "owl:disjointWith" as const;
/** PROV-O's delegation: an agent that acts for another agent, as a key that a delegation names acts for the key that delegated to it. */
export const PROV_ACTED_ON_BEHALF_OF = "prov:actedOnBehalfOf" as const;
export const PROV_ENDED_AT_TIME = "prov:endedAtTime" as const;
export const PROV_HAD_PLAN = "prov:hadPlan" as const;
/** PROV-O's qualified association of an activity with an agent, the class of the node that names the agent and the plan it followed, and the relation to it. */
export const PROV_ASSOCIATION = "prov:Association" as const;
export const PROV_QUALIFIED_ASSOCIATION = "prov:qualifiedAssociation" as const;
/** The relation from an association to the agent it names. */
export const PROV_AGENT_OF = "prov:agent" as const;
/** What an agent, an activity or an entity has on another thing, by any of PROV's relations. */
export const PROV_INFLUENCE = "prov:Influence" as const;
export const PROV_QUALIFIED_INFLUENCE = "prov:qualifiedInfluence" as const;
export const PROV_GENERATED = "prov:generated" as const;
export const PROV_GENERATED_AT_TIME = "prov:generatedAtTime" as const;
export const PROV_INVALIDATED = "prov:invalidated" as const;
export const PROV_INVALIDATED_AT_TIME = "prov:invalidatedAtTime" as const;
/** PROV-O's qualified invalidation, the class of a record that states which record a write ended as current, and when. */
export const PROV_INVALIDATION = "prov:Invalidation" as const;
/** PROV-O's time of a qualified influence, such as the write an invalidation states. */
export const PROV_AT_TIME = "prov:atTime" as const;
export const PROV_STARTED_AT_TIME = "prov:startedAtTime" as const;
export const PROV_USED = "prov:used" as const;
/** PROV-O's qualified usage of an entity by an activity, the class of a record that names what was used and how. */
export const PROV_USAGE = "prov:Usage" as const;
export const PROV_WAS_ASSOCIATED_WITH = "prov:wasAssociatedWith" as const;
export const PROV_WAS_ATTRIBUTED_TO = "prov:wasAttributedTo" as const;
export const PROV_WAS_DERIVED_FROM = "prov:wasDerivedFrom" as const;
export const PROV_WAS_ENDED_BY = "prov:wasEndedBy" as const;
export const PROV_WAS_GENERATED_BY = "prov:wasGeneratedBy" as const;
export const PROV_WAS_INFLUENCED_BY = "prov:wasInfluencedBy" as const;
export const PROV_WAS_INFORMED_BY = "prov:wasInformedBy" as const;
export const PROV_WAS_STARTED_BY = "prov:wasStartedBy" as const;

/** The prefix haibun's own terms are written under. */
export const HBN_PREFIX = "hbn:" as const;
/** haibun's term of a local name, written once here: a module names its terms through this, never as a literal under `hbn:`. */
export const hbnTerm = <L extends string>(local: L): `${typeof HBN_PREFIX}${L}` => `${HBN_PREFIX}${local}`;

/** The caveats a ZCAP-LD capability states (review C2): ZCAP-LD names the `caveat` property and leaves its types to each system, so
 *  haibun names its own and the terms each states: the hosts or origins a bind or a connection names, the range of its ports, the
 *  executables a process start runs, the kind of agent that holds the capability, as PROV names it, and the actions its holder may take. */
export const CAVEAT_TERMS = {
	HostCaveat: "hbn:HostCaveat",
	PortRangeCaveat: "hbn:PortRangeCaveat",
	ExecutableCaveat: "hbn:ExecutableCaveat",
	HolderCaveat: "hbn:HolderCaveat",
	ActionCaveat: "hbn:ActionCaveat",
	StepCaveat: "hbn:StepCaveat",
	PartOfCaveat: "hbn:PartOfCaveat",
	host: "hbn:caveatHost",
	from: "hbn:caveatPortFrom",
	to: "hbn:caveatPortTo",
	executable: "hbn:caveatExecutable",
	holder: "hbn:caveatHolder",
	action: "hbn:caveatAction",
	step: "hbn:caveatStep",
	partOf: "hbn:caveatPartOf",
	/** The record of the verified WebAuthn assertion that proves a holder is a person: a sub-property of `prov:wasDerivedFrom`, since no
	 *  standard term states the proof of an agent's kind. */
	provenBy: "hbn:provenBy",
} as const;

/**
 * The terms by which a feature relates to the waypoints it reaches, and a waypoint states its evidence (the waypoint roadmap's L0,
 * where a feature runs as its waypoints' proofs allow): a feature uses a waypoint whose proof it reads, which is PROV's `used`; it defines a waypoint it states, and
 * establishes one its wayfare makes hold; a waypoint's verdict is what its proof gave, and its read digest is the digest of the facts
 * its proof read. A feature's relations to its waypoints are one record of the feature. haibun names the terms PROV doesn't.
 */
export const WAYPOINT_TERMS = {
	FeatureWaypoints: "hbn:FeatureWaypoints",
	uses: PROV_USED,
	defines: "hbn:defines",
	establishes: "hbn:establishes",
	verdict: "hbn:verdict",
	readDigest: "hbn:readDigest",
} as const;
/** Where a declaration was made: a module's call, a feature's step or the step of a call. */
export const DECLARED_IN = "hbn:declaredIn" as const;
/** The digest of a saved declaration's statements for which its record lists the actions they run under. */
export const LINES_DIGEST = "hbn:linesDigest" as const;

/** The terms of a feature's trace, the evidence a plan of the features to run reads: a source at a digest is an entity every feature that
 *  read it at that digest used, and a feature's read of a store key is PROV's qualified usage of the key, which states the feature whose
 *  write it read. A store key is text, as a standing query's read keys are, so the keys a feature wrote aren't PROV's `generated`. The
 *  actuality's record states the class of the machine it ran on and the digest of its conditions, which key the evidence. haibun names
 *  the terms PROV doesn't. */
export const TRACE_TERMS = {
	SourceVersion: "hbn:SourceVersion",
	/** A feature's path below its config's base, by which the features of one config are told apart. */
	featurePath: "hbn:featurePath",
	source: "hbn:source",
	storeKey: "hbn:storeKey",
	writtenBy: "hbn:writtenBy",
	generatedKeys: "hbn:generatedKeys",
	reachedTypes: "hbn:reachedTypes",
	untestedLine: "hbn:untestedLine",
	untestedWhy: "hbn:untestedWhy",
	premises: "hbn:premises",
	premiseCount: "hbn:premiseCount",
	bindings: "hbn:bindings",
	request: "hbn:request",
	machine: "hbn:machine",
	conditions: "hbn:conditions",
	stepCount: "hbn:stepCount",
	external: "hbn:externalDigests",
	BackgroundLines: "hbn:BackgroundLines",
	config: "hbn:config",
	optionsDigest: "hbn:optionsDigest",
	sourcesDigest: "hbn:sourcesDigest",
} as const;
/** The activity that wrote a record as the store holds it, where it isn't the one that generated the record. PROV describes each version of a record as an entity of its own, which one
 *  activity generated, and a store holds a record's versions under one IRI, so haibun names the relation to the last of them apart from `prov:wasGeneratedBy`. */
export const WAS_REVISED_BY = hbnTerm("wasRevisedBy");
/** Each activity that rewrote a record into the shape its type declares now. The record states what its writers stated, in other terms, so the activity influenced it (`prov:wasInfluencedBy`)
 *  and neither generated nor revised it: a read of who wrote a record doesn't follow this relation. */
export const WAS_RESHAPED_BY = hbnTerm("wasReshapedBy");
/** Each id that a record had in this store before an update named it as its type does now. Only the update states it, on the record itself, so whoever reads the record reads its earlier ids and
 *  an earlier id reads as an absent one to anyone else. */
export const WAS_RENAMED_FROM = hbnTerm("wasRenamedFrom");
/** The activity whose outcome a record states, which the record's writer names: the reading of the text a declared record or an anchor is of, the step whose verdict an assertion
 *  is of, and each step that set a variable. A store states `prov:wasGeneratedBy` itself, of the activity that writes, which can be another one, so haibun names this relation apart. */
export const WAS_STATED_BY = hbnTerm("wasStatedBy");
/** The terms of a standing query (reactive-proof-graph.md, the staleness engine): a read statement a subscriber registers, which a
 *  write of a record it read evaluates again within the subscriber's read level. Neither PROV nor EARL names a registered query, so
 *  haibun names it; its verdict is a waypoint's verdict. Its statement is the statement as data with the line it renders as. The store
 *  keys its last evaluation read are text, as a feature's trace states them, and not records, so they aren't PROV's `used`. The step of
 *  its last evaluation generated its verdict, as PROV's `wasGeneratedBy` states of a record's first write, so haibun names the relation
 *  apart. An invalidation's depth counts the dependency edges between it and the write that started it. */
export const STANDING_QUERY_TERMS = {
	StandingQuery: "hbn:StandingQuery",
	statement: "hbn:statement",
	readKeys: "hbn:readKeys",
	evaluatedBy: "hbn:evaluatedBy",
	depth: "hbn:invalidationDepth",
} as const;
/** The terms of the status of the context a question would carry to a model: what a preview counts of the records and quads it resolves, the
 *  confidential records among them, and the state the preview is in. Neither PROV nor Web Annotation names a preview, so haibun does. */
export const CONTEXT_STATUS_TERMS = {
	ContextStatus: "hbn:ContextStatus",
	subjects: "hbn:contextSubjects",
	quads: "hbn:contextQuads",
	privateRecords: "hbn:contextPrivateRecords",
	state: "hbn:contextState",
} as const;
/** The terms of a refusal a queued record states as data: the cause of the refusal, and what a person does about it. schema.org's
 *  `error` holds their text, and neither schema.org nor PROV names the two as data, so haibun names them. */
export const REFUSAL_TERMS = { refused: "hbn:refused", remedy: "hbn:remedy" } as const;
/** The terms of a task: the command that shows it done, which a reviewer runs, and the work branch an agent claims it on. schema.org's
 *  Action names its outcome (`result`) and not how the outcome is checked or where its work is done, so haibun names them. */
export const TASK_TERMS = { check: "hbn:check", branch: "hbn:branch" } as const;
export const RDF_VALUE = "rdf:value" as const;
/** The compact term of the predicate that states a record's type, which a graph writes as `a`. */
export const RDF_TYPE_TERM = "rdf:type" as const;
export const RDFS_COMMENT = "rdfs:comment" as const;
export const RDFS_IS_DEFINED_BY = "rdfs:isDefinedBy" as const;
export const RDFS_LABEL = "rdfs:label" as const;
export const RDFS_SUB_CLASS_OF = "rdfs:subClassOf" as const;
export const RDFS_SUB_PROPERTY_OF = "rdfs:subPropertyOf" as const;
export const SCHEMA_ABOUT = "schema:about" as const;
/** The address a page states as its canonical one, the link relation `canonical` (RFC 6596). */
export const IANA_CANONICAL = "iana:canonical" as const;
export const SCHEMA_ACTION = "schema:Action" as const;
export const SCHEMA_ACTION_STATUS = "schema:actionStatus" as const;
export const SCHEMA_ACTIVE_ACTION_STATUS = "schema:ActiveActionStatus" as const;
export const SCHEMA_ADDITIONAL_TYPE = "schema:additionalType" as const;
export const SCHEMA_AGENT = "schema:agent" as const;
export const SCHEMA_ALTERNATE_NAME = "schema:alternateName" as const;
export const SCHEMA_ATTENDEE = "schema:attendee" as const;
export const SCHEMA_AUTHOR = "schema:author" as const;
export const SCHEMA_BOX = "schema:box" as const;
export const SCHEMA_BY_DAY = "schema:byDay" as const;
export const SCHEMA_BY_MONTH = "schema:byMonth" as const;
export const SCHEMA_BY_MONTH_DAY = "schema:byMonthDay" as const;
export const SCHEMA_COMPLETED_ACTION_STATUS = "schema:CompletedActionStatus" as const;
export const SCHEMA_CONTAINED_IN_PLACE = "schema:containedInPlace" as const;
export const SCHEMA_CONTENT_LOCATION = "schema:contentLocation" as const;
export const SCHEMA_DESCRIPTION = "schema:description" as const;
/** The days of the week as schema.org names them (https://schema.org/DayOfWeek), Monday first as ISO 8601 orders them. */
export const SCHEMA_DAYS_OF_WEEK = ["schema:Monday", "schema:Tuesday", "schema:Wednesday", "schema:Thursday", "schema:Friday", "schema:Saturday", "schema:Sunday"] as const;
export const SCHEMA_DIGITAL_DOCUMENT = "schema:DigitalDocument" as const;
export const SCHEMA_DOMAIN_INCLUDES = "schema:domainIncludes" as const;
export const SCHEMA_DURATION = "schema:duration" as const;
export const SCHEMA_VALID_FOR = "schema:validFor" as const;
export const SCHEMA_EMAIL_MESSAGE = "schema:EmailMessage" as const;
/** The work that a media object holds a form of. */
export const SCHEMA_ENCODES_CREATIVE_WORK = "schema:encodesCreativeWork" as const;
export const SCHEMA_ENCODING = "schema:encoding" as const;
export const SCHEMA_END_DATE = "schema:endDate" as const;
export const SCHEMA_END_TIME = "schema:endTime" as const;
export const SCHEMA_ERROR = "schema:error" as const;
export const SCHEMA_EVENT = "schema:Event" as const;
export const SCHEMA_EVENT_CANCELLED = "schema:EventCancelled" as const;
export const SCHEMA_EVENT_SCHEDULE = "schema:eventSchedule" as const;
export const SCHEMA_EVENT_SCHEDULED = "schema:EventScheduled" as const;
export const SCHEMA_EVENT_STATUS = "schema:eventStatus" as const;
export const SCHEMA_EXCEPT_DATE = "schema:exceptDate" as const;
export const SCHEMA_FAILED_ACTION_STATUS = "schema:FailedActionStatus" as const;
export const SCHEMA_AUDIO = "schema:audio" as const;
export const SCHEMA_IMAGE = "schema:image" as const;
export const SCHEMA_INSTRUMENT = "schema:instrument" as const;
export const SCHEMA_IS_PART_OF = "schema:isPartOf" as const;
/** The inverse of schema:isPartOf: the things that are part of a thing. */
export const SCHEMA_HAS_PART = "schema:hasPart" as const;
export const SCHEMA_IS_RELATED_TO = "schema:isRelatedTo" as const;
export const SCHEMA_LATITUDE = "schema:latitude" as const;
export const SCHEMA_LOCATION = "schema:location" as const;
export const SCHEMA_LONGITUDE = "schema:longitude" as const;
export const SCHEMA_MEDIA_OBJECT = "schema:MediaObject" as const;
export const SCHEMA_MENTIONS = "schema:mentions" as const;
export const SCHEMA_MESSAGE_ATTACHMENT = "schema:messageAttachment" as const;
export const SCHEMA_NAME = "schema:name" as const;
export const SCHEMA_OBJECT = "schema:object" as const;
export const SCHEMA_ORGANIZER = "schema:organizer" as const;
export const SCHEMA_PERSON = "schema:Person" as const;
export const SCHEMA_POTENTIAL_ACTION_STATUS = "schema:PotentialActionStatus" as const;
export const SCHEMA_RANGE_INCLUDES = "schema:rangeIncludes" as const;
export const SCHEMA_RECIPIENT = "schema:recipient" as const;
export const SCHEMA_REPEAT_COUNT = "schema:repeatCount" as const;
export const SCHEMA_REPEAT_FREQUENCY = "schema:repeatFrequency" as const;
export const SCHEMA_REPLACEE = "schema:replacee" as const;
export const SCHEMA_RESULT = "schema:result" as const;
export const SCHEMA_SAME_AS = "schema:sameAs" as const;
export const SCHEMA_SCHEDULE = "schema:Schedule" as const;
export const SCHEMA_SCHEDULED_TIME = "schema:scheduledTime" as const;
export const SCHEMA_SEND_ACTION = "schema:SendAction" as const;
export const SCHEMA_SHA256 = "schema:sha256" as const;
export const SCHEMA_SOFTWARE_SOURCE_CODE = "schema:SoftwareSourceCode" as const;
export const SCHEMA_SPATIAL_COVERAGE = "schema:spatialCoverage" as const;
export const SCHEMA_START_DATE = "schema:startDate" as const;
export const SCHEMA_START_TIME = "schema:startTime" as const;
export const SCHEMA_STEP = "schema:step" as const;
/** The collection of the objects an action acts upon; here, the types of the records a ticker writes, attempts or removes. */
export const SCHEMA_TARGET_COLLECTION = "schema:targetCollection" as const;
export const SCHEMA_THING = "schema:Thing" as const;
export const SCHEMA_WEB_PAGE = "schema:WebPage" as const;
/** The schema.org Action type of what a step does outside actuality's store, as Hydra types an operation with one. A read of the
 *  store's records and a write of them are stated by a contract's products, `written` and `changes`; a step states one of these
 *  where it acts on something else: a ReadAction reads it and changes nothing, a ViewAction opens a view a person reads, changes
 *  nothing and leaves actuality's record of the call, a ControlAction acts on actuality itself or its browser, an ActivateAction
 *  starts serving routes, a CreateAction makes a file or a process, an UpdateAction changes something actuality doesn't hold, a
 *  SendAction sends a message or a request, a SubscribeAction subscribes to a peer, a CheckAction inspects something outside
 *  actuality and changes nothing, so a waypoint's proof may run it, and an InformAction reports what a page observed to actuality's
 *  log or telemetry. */
export const OUTSIDE_ACTION = {
	read: "schema:ReadAction",
	view: "schema:ViewAction",
	control: "schema:ControlAction",
	activate: "schema:ActivateAction",
	create: "schema:CreateAction",
	update: "schema:UpdateAction",
	send: SCHEMA_SEND_ACTION,
	subscribe: "schema:SubscribeAction",
	check: "schema:CheckAction",
	inform: "schema:InformAction",
} as const;
export type TOutsideAction = (typeof OUTSIDE_ACTION)[keyof typeof OUTSIDE_ACTION];
export const SEC_ALLOWED_ACTION = "sec:allowedAction" as const;
export const SEC_CAPABILITY_ACTION = "sec:capabilityAction" as const;
/** The key an invocation of a capability is signed with. */
export const SEC_CAPABILITY_INVOCATION_METHOD = "sec:capabilityInvocationMethod" as const;
export const SEC_CAPABILITY_PROPERTY = "sec:capability" as const;
/** The document that states the keys of an identifier, which a DID document is (Controlled Identifiers 1.0). */
export const SEC_CONTROLLED_IDENTIFIER_DOCUMENT = "sec:ControlledIdentifierDocument" as const;
export const SEC_CONTROLLER_PROPERTY = "sec:controller" as const;
export const SEC_DATA_INTEGRITY_PROOF = "sec:DataIntegrityProof" as const;
/** The terms that an activity's JSON states as a `type`, unprefixed under the ActivityStreams 2.0 context or a context the activity
 *  states beside it, as LitePub's EmojiReact and Mastodon's Hashtag: the activities a federation sends and receives, and the objects
 *  they carry. */
export const AS_TERM = {
	create: "Create",
	update: "Update",
	delete: "Delete",
	follow: "Follow",
	join: "Join",
	leave: "Leave",
	accept: "Accept",
	reject: "Reject",
	undo: "Undo",
	announce: "Announce",
	like: "Like",
	emojiReact: "EmojiReact",
	offer: "Offer",
	note: "Note",
	tombstone: "Tombstone",
	group: "Group",
	person: "Person",
	application: "Application",
	service: "Service",
	hashtag: "Hashtag",
	orderedCollection: "OrderedCollection",
	orderedCollectionPage: "OrderedCollectionPage",
} as const;
/** The namespace of the elements of a sitemap (sitemaps.org protocol 0.9). */
export const SITEMAP_NAMESPACE = "http://www.sitemaps.org/schemas/sitemap/0.9";
/** The context document that defines the terms of `AS_TERM`. */
export const AS_CONTEXT_DOCUMENT = "https://www.w3.org/ns/activitystreams" as const;

/** The Data Integrity context document that W3C Verifiable Credential Data Integrity 1.0 and FEP-8b32 state, and the compact terms it
 *  binds that a proof states: its type, the cryptosuite of an Ed25519 proof over a document's canonical JSON (eddsa-jcs-2022), and the
 *  purpose of an assertion. Activity proofs and capability proofs state this one version. */
export const DATA_INTEGRITY = {
	context: "https://w3id.org/security/data-integrity/v2",
	proofType: "DataIntegrityProof",
	eddsaJcs2022: "eddsa-jcs-2022",
	assertionMethod: "assertionMethod",
} as const;

/** The base IRI of the Fediverse Enhancement Proposals, under which each proposal is named by its identifier. */
export const FEP_BASE = "https://w3id.org/fep/" as const;
export const SEC_EXPIRATION = "sec:expiration" as const;
export const SEC_INVOCATION_TARGET = "sec:invocationTarget" as const;
export const SEC_NONCE = "sec:nonce" as const;
export const SEC_PROOF = "sec:proof" as const;
export const SEC_PROOF_VALUE = "sec:proofValue" as const;
export const SEC_PUBLIC_KEY_MULTIBASE = "sec:publicKeyMultibase" as const;
export const SEC_REVOKED = "sec:revoked" as const;
export const SEC_VERIFICATION_METHOD = "sec:VerificationMethod" as const;
export const SKOS_BROAD_MATCH = "skos:broadMatch" as const;
export const SKOS_BROADER = "skos:broader" as const;
export const SKOS_CONCEPT = "skos:Concept" as const;
export const SKOS_CONCEPT_SCHEME = "skos:ConceptScheme" as const;
export const SKOS_EXACT_MATCH = "skos:exactMatch" as const;
export const SKOS_PREF_LABEL = "skos:prefLabel" as const;
export const SOSA_HAS_RESULT = "sosa:hasResult" as const;
export const SOSA_MADE_BY_SENSOR = "sosa:madeBySensor" as const;
export const SOSA_OBSERVED_PROPERTY = "sosa:observedProperty" as const;
export const SOSA_PHENOMENON_TIME = "sosa:phenomenonTime" as const;
export const SOSA_RESULT_TIME = "sosa:resultTime" as const;
export const XSD_MAX_EXCLUSIVE = "xsd:maxExclusive" as const;
export const XSD_MAX_INCLUSIVE = "xsd:maxInclusive" as const;
export const XSD_MIN_EXCLUSIVE = "xsd:minExclusive" as const;
export const XSD_MIN_INCLUSIVE = "xsd:minInclusive" as const;
export const XSD_PATTERN = "xsd:pattern" as const;
export const DID_SERVICE = "didv:service" as const;
/** The property that states a key of an identifier's document, which DID Core takes from the security vocabulary. */
export const SEC_VERIFICATION_METHOD_PROPERTY = "sec:verificationMethod" as const;
export const GEO_LAT = "geo:lat" as const;
export const GEO_LONG = "geo:long" as const;
export const GEOSPARQL_AS_WKT = "geosparql:asWKT" as const;
/** The terms that state a record's place, exact or linked, which a coarser place projection removes. */
export const SPATIAL_PREDICATE_TERMS: readonly string[] = [
	SCHEMA_LATITUDE,
	SCHEMA_LONGITUDE,
	GEOSPARQL_AS_WKT,
	SCHEMA_BOX,
	SCHEMA_LOCATION,
	SCHEMA_CONTENT_LOCATION,
	SCHEMA_SPATIAL_COVERAGE,
	SCHEMA_CONTAINED_IN_PLACE,
	GEO_LAT,
	GEO_LONG,
];

// X-DECISION: UNTP is pinned at 0.7.0, the version published when this was written: its tag v0.7.0 (2026-05-04) is the latest release
// of https://opensource.unicc.org/un/unece/uncefact/spec-untp, and its context document is served at the IRI UNTP_CONTEXT states.
// 0.8.0 is that repository's working version, and its context IRI isn't served. A later version replaces this one and its context document.
/** The version of the UN Transparency Protocol whose Digital Conformity Credential (DCC) the terms below name. */
export const UNTP_VERSION = "0.7.0" as const;
/** The JSON-LD context document a Digital Conformity Credential states, which UNTP publishes as one document for every credential type of a version. */
export const UNTP_CONTEXT = `${NAMESPACE.untp}${UNTP_VERSION}/context/` as const;
/** The IRI of UNTP's Digital Conformity Credential type, and of the ConformityAttestation that is its subject. */
export const UNTP_DIGITAL_CONFORMITY_CREDENTIAL = `${NAMESPACE.untp}DigitalConformityCredential` as const;
export const UNTP_CONFORMITY_ATTESTATION = `${NAMESPACE.untp}ConformityAttestation` as const;
/** The compact terms UNTP's context binds that a Digital Conformity Credential states as the `type` of the credential and of each node of its subject. */
export const UNTP_TERM = {
	DigitalConformityCredential: "DigitalConformityCredential",
	ConformityAttestation: "ConformityAttestation",
	ConformityAssessment: "ConformityAssessment",
	ConformityScheme: "ConformityScheme",
	ConformityTopic: "ConformityTopic",
	Criterion: "Criterion",
	Party: "Party",
} as const;
