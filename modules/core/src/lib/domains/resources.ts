/**
 * The vocabulary and topology of the records a graph stores. It defines what a graph resource is, how it is typed, how it links
 * and how access to it is governed. The modules below declare each part, and this module re-exports them. It holds the schemas of
 * the time a record was generated and of the field that orders a type's records. These modules don't import a node built-in, so
 * each runs in a browser.
 *
 * Modules:
 *   - resource-identity.ts: resource identity (id/type), the haibun namespace and the base schema of a persisted type
 *   - access-levels.ts: the access levels and the rules that compare them
 *   - readable.ts: which stored records a read returns
 *   - record-labels.ts: the labels of the record types core declares
 *   - link-relations.ts: LinkRelations and EdgePredicates, the semantic labels for properties and edges, and their ancestry
 *   - domain-topology.ts: TPropertyDef, TEdgeDef and THypermediaTopology, the shape of a node-type declaration
 *   - index-view.ts: how the index shows a type's records and the calls a record offers
 *   - domain-definition.ts: TDomainDefinition and TRegisteredDomain, how steppers register a domain
 *   - note-domain.ts, taxonomy-domains.ts, reaction-domains.ts, principal-record.ts, web-annotation.ts, record-history.ts: the schemas of core's record types
 *   - discourse-writes.ts: the writes of notes and annotations over a quad store
 *
 * The model follows JSON-LD, ActivityStreams and RDF. A node label is a local handle. `type` is the RDF class URI that
 * JSON-LD emits. `id` is the IRI.
 */
import * as z from "zod";
import { LinkRelations } from "./link-relations.js";
import { statesGenerated, type THypermediaTopology } from "./domain-topology.js";

export * from "./resource-identity.js";
export * from "./access-levels.js";
export * from "./readable.js";
export * from "./record-labels.js";
export * from "./link-relations.js";
export * from "./domain-topology.js";
export * from "./record-identity.js";
export * from "./index-view.js";
export * from "./domain-definition.js";
export * from "./note-domain.js";
export * from "./taxonomy-domains.js";
export * from "./reaction-domains.js";
export * from "./principal-record.js";
export * from "./web-annotation.js";
export * from "./record-history.js";
export * from "./discourse-writes.js";

/** The time a record was generated (`prov:generatedAtTime`): as a date, and as the ISO text a type declared by its context holds.
 *  Every record a store holds states it, and a store refuses a write or a stored record without it. */
/** The refusal of a record whose generatedAtTime is missing or isn't a time, which a coerced date can't tell apart. */
export const GENERATED_AT_TIME_UNREAD = "the record states no generatedAtTime, or one that isn't a time: state when it was generated, as an ISO 8601 date and time";
export const GeneratedAtTimeSchema = z.coerce.date({ error: GENERATED_AT_TIME_UNREAD });
export const GeneratedAtTimeTextSchema = z.string();

/** The field a type's records are sorted by where a query doesn't state one: the field it declares, or the time each was generated, or
 *  the id of a record that states no such time. */
export const sortFieldOf = (topology: Pick<THypermediaTopology, "defaultSort" | "heldBy" | "id">): string =>
	topology.defaultSort ?? (statesGenerated(topology) ? LinkRelations.GENERATED_AT_TIME.rel : topology.id);
