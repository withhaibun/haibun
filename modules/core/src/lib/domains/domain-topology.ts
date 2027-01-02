/**
 * The hypermedia topology a stepper declares for a persisted type: its properties, its edges, its keys and the levels of its
 * records. The hypermedia builder (`hypermedia.ts`) derives the concern catalog and the served JSON-LD context from it.
 */
import { itemAt } from "./item-at.js";
import { ACCESS_BROADEST_FIRST, type AccessLevel } from "./access-levels.js";
import { HAIBUN_PREFIX, RESOURCE_LABEL } from "./resource-identity.js";
import { HAS_BODY_EDGE, OWNED_BODY } from "./record-labels.js";
import { isHostOnly, LinkRelations, namesParty, REL_CONTEXT, statesAuthority, type TPartyPredicate, type TPartyRel, type TRel } from "./link-relations.js";
import type { THolding } from "./holding.js";
import { selfNamedFields, sourceFieldsOf, type TRecordIdentity } from "./record-identity.js";
import type { TIncomingTally, TIndexView, TOfferedCall } from "./index-view.js";
import type { TRegisteredDomain } from "./domain-definition.js";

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
/** A name property definition: the field whose relation is name declares the media type of the name it holds, as a content field
 *  declares the media type of the text it holds. */
export type TNamePropertyDef = { rel: "name"; mediaType: string; iri?: string };

/** Who states the party that a field names. `writer`: the caller that writes the record, whom the store states from the call in progress, refusing another. `signer`: whoever signed the document
 *  that the record came from, whom the step that verified it writes, so the field is marked `writtenByEngine`. `source`: what the record was read from, which nobody signed for, or any caller that
 *  names another party, so a view shows the source beside the name. */
export const MAKER = { writer: "writer", signer: "signer", source: "source" } as const;
export type TMaker = keyof typeof MAKER;
/** A relation, with who states the party where the relation names one. Any other field may state it too, such as an issuer that an outside vocabulary's term names. */
type TStatedRel = { rel: Exclude<TRel, TPartyRel>; maker?: TMaker } | { rel: TPartyRel; maker: TMaker };
/** Returns a relation as a type declared by data states it: a party it names is one that a source states, which claims the least. */
export const sourcedRel = (rel: TRel): TStatedRel => (namesParty(rel) ? { rel, maker: MAKER.source } : { rel });

/**
 * A property whose vocabulary IRI isn't its rel's default. The rel still determines behaviour (sort, facet,
 * presentation). The served `@context` maps the field to `iri`, so a standards-conformant field carries its own term
 * instead of the placeholder IRI of a catch-all rel. For example, a consumer field `dueDate` maps to `ex:dueDate` under
 * the consumer's declared prefix. `iri` is a CURIE whose prefix the context declares (topology.namespaces). `mediaType`
 * is the media type of the text the field holds, where a reader renders it, such as markdown whose links a reader follows.
 */
export type TTermPropertyDef = { iri: string; vocab?: string; mediaType?: string } & TStatedRel;

/** What a property holds whose relation reaches a resource (`REL_RANGE.iri`) and whose values aren't records of a store: an address outside the
 *  store, such as another server's actor or a standard's IRI, or an id that no edge links, since the declaration
 *  can't name the type of its record or no record is written for it. */
export const PROPERTY_HOLDS = { address: "address", unlinkedId: "unlinkedId" } as const;
/** A property that states what its values are, under a relation that an edge to a record also uses. */
export type THeldPropertyDef = { holds: (typeof PROPERTY_HOLDS)[keyof typeof PROPERTY_HOLDS]; iri?: string } & TStatedRel;

/** The mark of a property or an edge that its type's own steps check and write: who alone writes it, as a type's own `writtenByEngine` states of its whole records. */
type TEngineWritten = { writtenByEngine: TWrittenByEngine };
/** The mark of a property or an edge that names the party a signature made later, with no caller, is made as (`actingParty`). A store takes a changed value of it from a party that the call in
 *  progress acts as (`runWritingAs`) and refuses it stated as text. `served` marks a field that may name anyone, such as a Note's author, and holds a value to the rule where it is an address that
 *  this instance serves, such as an actor it hosts, since this instance signs what that actor sends. No party is taken from such a field alone. */
export type TSignsAs = true | "served";
type TSigner = { signsAs: TSignsAs };
/** The mark of a property that states the widest level its record was prepared for, such as the level a copy of a photo without its place was made for. A store refuses a write that has a record
 *  read more widely than the property states, and one without it more widely than confidential. */
type TBoundsLevel = { boundsLevel: true };

export type TPropertyDef =
	| Exclude<TRel, TPartyRel>
	| ((TContentPropertyDef | TTermPropertyDef | TNamePropertyDef | THeldPropertyDef) & Partial<TEngineWritten & TSigner & TBoundsLevel>)
	| ({ rel: TPartyRel; maker: TMaker; iri?: string } & Partial<TEngineWritten & TSigner & TBoundsLevel>)
	| ((TEngineWritten | TSigner | TBoundsLevel) & Partial<TEngineWritten & TSigner & TBoundsLevel> & TStatedRel & { iri?: string });

/** Returns the relation a property declares, written as the relation alone or as a definition that states it. */
export const relOfProperty = (def: string | { rel: string }): string => (typeof def === "string" ? def : def.rel);

function isContentPropertyDef(def: TPropertyDef | undefined): def is TContentPropertyDef {
	return typeof def === "object" && def.rel === "content" && "mediaType" in def;
}

/** The kind of the Body that holds the document a key signed, which a record of authority, such as a credential or a delegation, keeps as the evidence of what it states. */
export const SIGNED_BODY_KIND = "signed";

/** A content field a type declares: the field, the media type of the form it holds, and the kind of the Body that holds the form,
 *  where the type states one. */
export type TContentField = { field: string; mediaType: string; kind?: string };

/** Returns the content fields a type's properties declare. A store writes the text of each as a form of a Body the record owns.
 *  Every store then holds a record's content in its Bodies. */
export const contentFieldsOf = (properties: Readonly<Record<string, TPropertyDef>>): TContentField[] =>
	Object.entries(properties).flatMap(([field, def]) =>
		isContentPropertyDef(def) ? [{ field, mediaType: def.mediaType, ...(def.kind === undefined ? {} : { kind: def.kind }) }] : [],
	);

/** Returns the fields of a type whose values have a meaning only on the computer that holds the store. */
export const hostOnlyFieldsOf = (properties: Readonly<Record<string, TPropertyDef>>): string[] =>
	Object.entries(properties).flatMap(([field, def]) => (isHostOnly(relOfProperty(def)) ? [field] : []));

/** Returns who alone writes each property and each edge of a type that its topology marks `writtenByEngine`, by its name, or undefined where it marks none. */
export function engineFieldsOf({ properties, edges }: Pick<THypermediaTopology, "properties" | "edges">): Readonly<Record<string, TWrittenByEngine>> | undefined {
	const marked = Object.entries({ ...properties, ...edges }).flatMap(([field, def]) =>
		typeof def === "object" && "writtenByEngine" in def && def.writtenByEngine !== undefined ? [[field, def.writtenByEngine] as const] : [],
	);
	return marked.length === 0 ? undefined : Object.fromEntries(marked);
}

/** Returns who alone writes the records of a type: the steps or the engine its topology marks, or the engine where they record what actuality did, or undefined where any caller writes them. */
export const recordWriterOf = ({ writtenByEngine, observesActuality }: Pick<THypermediaTopology, "writtenByEngine" | "observesActuality">): TWrittenByEngine | undefined =>
	writtenByEngine ?? observesActuality;

/** Returns the property of a type that bounds the level of its records (`boundsLevel`), or undefined where it marks none. */
export const levelBoundOf = ({ properties }: Pick<THypermediaTopology, "properties">): string | undefined =>
	Object.entries(properties).find(([, def]) => typeof def === "object" && "boundsLevel" in def && def.boundsLevel === true)?.[0];

/** Returns each property and edge of a type that names the party a later signature is made as, with its mark (`signsAs`), or undefined where it marks none. */
export function signerFieldsOf({ properties, edges }: Pick<THypermediaTopology, "properties" | "edges">): Readonly<Record<string, TSignsAs>> | undefined {
	const marked = Object.entries({ ...properties, ...edges }).flatMap(([field, def]) =>
		typeof def === "object" && "signsAs" in def && def.signsAs !== undefined ? [[field, def.signsAs] as const] : [],
	);
	return marked.length === 0 ? undefined : Object.fromEntries(marked);
}

/** Returns who states the party that each property and edge of a type names, by its name (`TMaker`). */
export const makersOf = ({ properties, edges }: Pick<THypermediaTopology, "properties" | "edges">): Readonly<Record<string, TMaker>> =>
	Object.fromEntries(
		Object.entries({ ...properties, ...edges }).flatMap(([field, def]) => (typeof def === "object" && "maker" in def && def.maker !== undefined ? [[field, def.maker]] : [])),
	);

/** Returns the properties and edges of a type that state authority, under a relation that does, as the party a later signature is made as, or as the signer of a verified document, which any caller could write: neither the type nor the
 *  field is marked `writtenByEngine`. */
export function openAuthorityFieldsOf(topology: Pick<THypermediaTopology, "properties" | "edges" | "writtenByEngine" | "observesActuality">): string[] {
	if (recordWriterOf(topology) !== undefined) return [];
	const marked = engineFieldsOf(topology);
	const signers = Object.entries(signerFieldsOf(topology) ?? {}).flatMap(([field, mark]) => (mark === true ? [field] : []));
	const verified = Object.entries(makersOf(topology)).flatMap(([field, maker]) => (maker === MAKER.signer ? [field] : []));
	const stating = Object.entries(topology.properties).flatMap(([field, def]) => (statesAuthority(relOfProperty(def)) ? [field] : []));
	return [...new Set([...stating, ...signers, ...verified])].filter((field) => marked?.[field] === undefined);
}

/** Returns the fields and edges by which a type's identity names the source of an outside name, and which any caller could write. */
export function openSourceFieldsOf(topology: Pick<THypermediaTopology, "identity" | "properties" | "edges" | "writtenByEngine" | "observesActuality">): string[] {
	if (recordWriterOf(topology) !== undefined) return [];
	const marked = engineFieldsOf(topology);
	return sourceFieldsOf(topology.identity).filter((field) => marked?.[field] === undefined);
}

/** The refusal of a claim whose key is empty, or names a field or edge the type doesn't declare, which says what the key lists. */
export const claimKeyRefusal = (persistedAs: string, unnamed: readonly string[]): string =>
	`${persistedAs} declares a claim whose key ${unnamed.length === 0 ? "is empty" : `lists ${unnamed.join(", ")}, which the type doesn't declare`}. A claim's key lists one or more of the type's fields and edges`;

/** The refusal of a claim whose type doesn't declare the property that is set when the claim is recalled. */
export const claimUnrecalledRefusal = (persistedAs: string): string =>
	`${persistedAs} declares a claim but not the property ${LinkRelations.INVALIDATED_AT_TIME.rel}, which is set when the claim is recalled. Declare that property`;

/** The refusal of a claim that no edge of its type names as the claim's maker, declared removedByMaker. */
export const claimWithoutMakerRefusal = (persistedAs: string): string =>
	`${persistedAs} declares a claim but no edge with removedByMaker, which identifies who made the claim. Set removedByMaker on the edge to the claim's maker`;

/** The refusal of a type whose terms are in a vocabulary its namespaces don't map. */
export const vocabularyUnboundRefusal = (persistedAs: string, vocabulary: string): string =>
	`persisted domain "${persistedAs}" defines its terms in the vocabulary "${vocabulary}", which has no entry in its namespaces. Add it to namespaces`;

/** Returns why a type's claim declaration doesn't hold, or undefined where it holds or the type doesn't declare a claim: its key names
 *  one or more of the type's fields and edges, the type declares `invalidatedAtTime`, and an edge declared `removedByMaker` names its maker. */
export function claimDeclarationError({ persistedAs, claim, properties, edges }: Pick<THypermediaTopology, "persistedAs" | "claim" | "properties" | "edges">): string | undefined {
	if (claim === undefined) return undefined;
	const declared = { ...properties, ...edges };
	const unnamed = claim.key.filter((field) => declared[field] === undefined);
	if (claim.key.length === 0 || unnamed.length > 0) return claimKeyRefusal(persistedAs, unnamed);
	if (properties[LinkRelations.INVALIDATED_AT_TIME.rel] === undefined) return claimUnrecalledRefusal(persistedAs);
	if (!Object.values(edges === undefined ? {} : edges).some(({ removedByMaker }) => removedByMaker === true)) return claimWithoutMakerRefusal(persistedAs);
	return undefined;
}

/** Returns the edges a topology declares. A type with a content property owns the Bodies a write partitions its content into,
 *  through `hasBody`, where its topology doesn't declare that edge. */
export function topologyEdges({ properties, edges }: Pick<THypermediaTopology, "properties" | "edges">): Record<string, TEdgeDef> {
	const declared = edges === undefined ? {} : edges;
	return Object.values(properties).some(isContentPropertyDef) && declared[HAS_BODY_EDGE] === undefined ? { [HAS_BODY_EDGE]: OWNED_BODY, ...declared } : declared;
}

/** Returns the vocabulary IRI a property declares (TTermPropertyDef), or undefined where it doesn't declare one and its rel's IRI applies. */
export function propertyIriOf(def: TPropertyDef | undefined): string | undefined {
	return typeof def === "object" && "iri" in def ? def.iri : undefined;
}

/** Returns the JSON-LD `@vocab` IRI a property declares for its string values (TTermPropertyDef), when its values name terms in that vocabulary. */
export function propertyVocabOf(def: TPropertyDef | undefined): string | undefined {
	return typeof def === "object" && "vocab" in def ? def.vocab : undefined;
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
	if (namespaces?.[vocabulary] === undefined) throw new Error(vocabularyUnboundRefusal(persistedAs, vocabulary));
	return `${vocabulary}:${persistedAs}.${field}`;
}

/** The ontology's name of a type's field or edge as a property: the type and the field. */
export const fieldPropertyId = (persistedAs: string, field: string): string => `${persistedAs}.${field}`;

/** The key by which the published contexts of standards name a node, as JSON-LD's `@id` does (JSON-LD 1.1 §4.1.2). */
const STANDARD_ID = "id";

/** Whether a published context the type conforms to (`standardContexts`) names a record by the type's id field, as the W3C's does by `id`. A document then states the id as `@id` alone. */
export const idNamesNode = ({ id, standardContexts = [] }: Pick<THypermediaTopology, "id" | "standardContexts">): boolean => standardContexts.length > 0 && id === STANDARD_ID;

/** Returns the types an edge's range lists. */
export const edgeRanges = (edge: { range: string | string[] }): string[] => (Array.isArray(edge.range) ? edge.range : [edge.range]);

/** Whether a range is open: `Resource`, which reaches a record of any type or an IRI. An open range isn't a type with records and a
 *  table, so a read names an edge's target by its id or IRI and doesn't read a table of the range. Every other range is a persisted type. */
export const isOpenRange = (range: string): boolean => range === RESOURCE_LABEL;

/** What an edge's ranges reach: the persisted types whose tables hold its targets (an open range reaches each persisted type), and
 *  whether a range is open, so a target may be an IRI that no persisted type holds. */
export function edgeReach(ranges: readonly string[], persisted: readonly string[]): { reaches: string[]; open: boolean } {
	const open = ranges.some(isOpenRange);
	return { reaches: open ? [...persisted] : ranges.filter((range) => persisted.includes(range)), open };
}

/** An edge definition and its target node type. The rel resolves from EdgePredicates[key]. A domain-specific edge
 *  outside the standard set states an explicit rel. A consumer vocabulary's edge declares an upper ontology pointer as
 *  its rel, such as `fromActor` or `toActor`, and `iri` carries its own term. The edge key is the written edge label,
 *  the rel classifies it and the iri serves it. `rolePriority` orders actor edges when a node carries several, and the
 *  highest names its container or lane. It uses the same scale as the core rels' declared rolePriority. */
export type TEdgeDef = TEdgeTraits & ({ rel?: Exclude<TRel, TPartyRel>; maker?: TMaker } | { rel: TPartyRel; maker: TMaker }) & TRemoval;
/** Set on an edge whose maker is the writer, where a store removes the record only for the principal it reaches, or for the instance acting as itself, so one caller can't remove another's tag or
 *  reaction. A store refuses such a record where it can't state its writer, and writes one without this mark and without the edge. */
type TRemoval = { removedByMaker?: undefined } | { maker: typeof MAKER.writer; removedByMaker: true };
/** The edges a type declares. An edge whose key is a predicate that names a party states no relation, and declares its maker as one that states it does. */
export type TDeclaredEdges = Record<string, TEdgeDef> & { [K in TPartyPredicate]?: TEdgeDef & { maker: TMaker } };
type TEdgeTraits = {
	/** The edge's target type, or each type it may target where it has more than one. */
	range: string | string[];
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
	/** Set where the record's access level may not be broader than the target's, as a tag, a reaction or a note on a record is
	 *  bounded by that record: a store refuses a write whose level is broader than a target's, or whose target it can't read. */
	boundsLevel?: true;
	/** Set where the record states something of the edge's target alone, as a revision keeps an earlier state of its record: a store that
	 *  removes the target removes the record with it, and one that restricts the target to fewer readers restricts the record, whatever audience
	 *  the write is confined to. A target that is opened leaves the record at its level. */
	dependent?: true;
	/** Set where the record adds to what the edge's target holds, as a tagging adds its record to a concept and a narrower concept adds its records to a broader one. A write or a removal of the
	 *  record makes stale each record that was derived from the target. */
	addsTo?: true;
	/** Set where the edge records what actuality did, as the host an observed request reached does, and not a feature's data. A
	 *  step's contract doesn't list a write of it, since actuality writes it while any step is in progress. */
	observesActuality?: true;
	/** Set where the code that checks what the edge states writes it alone, while any caller writes the rest of the record. */
	writtenByEngine?: TWrittenByEngine;
	/** Set where the edge reaches the party that a signature made later, with no caller, is made as (`TSignsAs`). */
	signsAs?: TSignsAs;
	/** Set where a read composes the edge and no write states it, as an assertion set's member is part of its set only under `assuming`:
	 *  a store refuses a write that states it. */
	composed?: true;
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

/** The relations of a field that states where a document is: its path, or its web address. */
const LOCATING_RELS: readonly string[] = [LinkRelations.FILE_PATH.rel, LinkRelations.URL.rel];

/** Returns the field whose value, a path or a web address, alone names a record of a type: a name that is its own source, which the type maps to one of `LOCATING_RELS` (`relOf`). Such a
 *  record's id is that value, so a document's path names it. */
export const locatingField = (identity: TRecordIdentity, relOf: (field: string) => string | undefined): string | undefined =>
	selfNamedFields(identity).find((field) => {
		const rel = relOf(field);
		return rel !== undefined && LOCATING_RELS.includes(rel);
	});

/** Who alone writes a type's records: `true` for an engine's own work, as actuality's step records and the staleness engine's invalidations are written, or the methods of
 *  the steps that check what a record states before it is written, where a check of authority or identity trusts the record. A refusal names those steps. */
export type TWrittenByEngine = true | readonly [string, ...string[]];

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
	 * multi-valued. An example is a `Principal` that is the target of `prov:wasAttributedTo`
	 * (range `prov:Agent`).
	 */
	subClassOf?: string | string[];
	/**
	 * owl:disjointWith: the declared types that don't share a record with this one, for a case a standard vocabulary doesn't
	 * state. An axiom citing it names the origin of the domain that declares it.
	 */
	disjointWith?: readonly string[];
	id: string;
	/** The address scheme, or each address prefix, whose addresses name a record of this type by its id, such as `did:` for an agent
	 *  whose id is its did. The link grammar's `locatedAt` reads it, so a resource-ranged label whose value is such an address names the record. Absent
	 *  means the type is located by a path or web address alone, where its identity states where a document is (`locatingField`). */
	idScheme?: string | readonly string[];
	/** What identifies a record of the type, in the order a store tries the forms. A store makes a record's id from the first whose fields the record states, and refuses a write that states another. */
	identity: TRecordIdentity;
	/** The fields and edges that state the claim a record makes, apart from its maker and its source, such as a tagging's target and
	 *  concept. A type that declares it declares `invalidatedAtTime` and an edge declared `removedByMaker`. A correction names the claim's
	 *  EARL test case (`claimTestCase`), whose id is the type and a digest of the key's values, so the same statement from another
	 *  source names the same test case. */
	claim?: { readonly key: readonly string[] };
	properties: Record<string, TPropertyDef>;
	edges?: TDeclaredEdges;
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
	 * Set where the type's records state how the deployment is set up, and not a feature's data: a credential format, a check a
	 * verifier makes, a capability, a proof's use. A view hides the type with the other configuration types, behind one control
	 * that shows them (`typeGroupsOf`). A type is configuration or instrumentation, not both.
	 */
	configuration?: true;
	/** Set where the type's records are what a protocol or a store keeps to do its work, which a person doesn't read for itself, as a
	 *  Body that holds a record's text or a key a session keeps is. A reader doesn't react to or tag them (`annotatableTypes`). */
	plumbing?: true;
	/** What a caller holds by the type's records, as `show holdings` groups what a proof of the caller's starts from (`HOLDING`), and the field that names a record's holder. Absent means a
	 *  record of the type isn't something a caller holds, such as a page it visited. */
	holding?: THolding;
	/** Set where the type's records are written by the code that keeps them alone: every store refuses a write or a removal of one outside its write path (`refuseEngineWrite`). A type of which
	 *  only some properties or edges are so marks each of those instead, and a store refuses a write that changes one and a removal of a record that holds one. */
	writtenByEngine?: TWrittenByEngine;
	/**
	 * Set where the type's records record what actuality did, and not a feature's data: a step's record, a fact it asserts, a
	 * variable it sets, a message it logs, an assertion of a test and an HTTP exchange observed on the network. Actuality alone writes them, as
	 * it does a type marked `writtenByEngine`, and it does so while any step is in progress, so a step's contract doesn't list a write of them.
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
	 * states that core derives the records from the declarations and rejects a write. `access ring` states that the store's ring of
	 * recent reads and writes holds them, as `StoreAccess` records.
	 */
	heldBy?: THeldBy;
	/** The default sort field when a query doesn't specify one. It must be one of this type's sort columns. Declare it for a type whose event or content time differs from its record creation time, such as an email's received time and its import time. Where a type doesn't declare it, queries sort by the field `sortFieldOf` returns. */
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
	 * Set where people edit the type's records: a store stamps `updated` (`as:updated`) on each write that changes a record it holds, so
	 * a reader reads that the record was edited, and writes the earlier state of each part the write changes as a `Revision` in the same
	 * unit. A type that states it declares `updated` in its schema. Absent means a write replaces what the store holds without a stamp.
	 */
	keepsRevisions?: true;
	/**
	 * Set where a record of the type that was sent, one that states whom it is addressed to (`as:to`), isn't changed in place: saving an edit of it makes a new
	 * record that replies where it did, a fork, and the record stays as it was sent. A view names the action of its edit by this, `Save` or `Fork`.
	 */
	forksWhenSent?: true;
	/**
	 * Set where a record of the type isn't changed once it is written, since what others wrote depends on what it states: a store refuses a write
	 * that changes a field or an edge of the record, or what it owns (`RecordChanges`). A write leaves the record's time as it was first written, and
	 * restricts its level and never opens it, so a reader of a wider level writes another record. Absent means a write changes the fields it states.
	 */
	writtenOnce?: true;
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

/** The key of an augmentation that reaches every type a reader annotates (`annotatableTypes`). */
export const ANNOTATABLE = "*annotatable";

/** Where core holds the records of a type that core writes or derives (`THypermediaTopology.heldBy`). */
export const HELD_BY = { inMemoryStore: "in-memory store", declarations: "declarations", accessRing: "access ring" } as const;
export type THeldBy = (typeof HELD_BY)[keyof typeof HELD_BY];

/** Whether each record of a type states when it was generated (`prov:generatedAtTime`). A record that a store, the memory or the access ring
 *  holds was written at a time. A record core derives from the declarations wasn't, so its type doesn't declare the field and no view shows one. */
export const statesGenerated = ({ heldBy }: { heldBy?: THeldBy }): boolean => heldBy !== HELD_BY.declarations;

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
