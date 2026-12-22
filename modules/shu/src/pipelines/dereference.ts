/**
 * The read of one record with its edges, and what the record offers its reader: the graph's context, the calls the reader may follow and
 * the call that reads the record at the other end of each edge. haibun's read and a deployment's read of its own store both make it, so a
 * record states the same links, the same refusal and the same JSON-LD document whichever serves it.
 */
import { AccessQuery, HELD_BY, LinkRelations, contextDocumentAddress, declaredEdgeRel, isPersisted, isSubPropertyOf, topologyEdges } from "@haibun/core/lib/domains/resources.js";
import { CallLinksSchema, RECORD_REL, type TCallLink, type TCallLinks } from "@haibun/core/lib/domains/call-links.js";
import { typeDescribedBy } from "@haibun/core/lib/domains/hypermedia.js";
import { persistedDomainOf } from "@haibun/core/lib/domains/domains.js";
import { HELD_WHILE, REFUSAL_CAUSE, REMEDY, type TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import { typeCollectionRemedy } from "@haibun/core/lib/domains/references.js";
import { PAGE_ROWS, pageBound } from "@haibun/core/lib/quad-types.js";
import { offeredLinksOf, readDeclarationsOf } from "@haibun/core/lib/records/derivations/read-records.js";
import { partsOfDomains, recordDocument } from "@haibun/core/lib/records/derivations/record-document.js";
import { readIdOf, recordIri, recordOfIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import type { TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { addressKey } from "@haibun/core/lib/records/pipelines/declared-edge-reads.js";
import { withReadStates } from "@haibun/core/lib/records/pipelines/read-states.js";
import { recordWithEdges, type TRecordWithEdges } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { readReferenceNamings } from "@haibun/core/lib/records/pipelines/reference-naming.js";
import type { TStaleRecordsPorts } from "@haibun/core/lib/records/pipelines/stale-reads.js";
import type { TRemedy } from "@haibun/core/lib/rpc-wire.js";
import { recordFrame } from "../derivations/record-frame.js";

/** The calls of the instance that serves a record: the step that reads a record with its edges, the step that reads the records of a
 *  type, and the calls that change the record, which only an instance that serves such steps offers. */
export type TRecordCalls = {
	record: string;
	query: string;
	/** Returns the calls that change `record`, whose type declares the edges `replies` as replies to it. */
	changes?: (record: TRecordName, replies: readonly string[]) => TCallLinks;
};

/** A dereferenced record: the record with the graph's `@context` and its links, its edges, the counts of its edges, its states to the
 *  reader, and the frame of a Class or Property record. */
export type TDereferenced = Omit<TIndividualWithEdges, "vertex"> &
	Pick<TRecordWithEdges, "outgoingCount"> & { vertex: Record<string, unknown> & { "@context": string; _links: TCallLinks } };

/** The refusal of a read that didn't find a record, or of a read it takes: its cause and what the reader does next. */
export type TRefusedRead = { refused: TRefusalCause; remedy: TRemedy };

/** The issue of an id that is a record's full `@id`, which names the short id the read takes. */
export const fullIdIssue = (iri: string, id: string): string => `${iri} is the record's full @id, and this read takes the short id. Read it as ${id}`;

/** Returns the call that reads one record with its edges, which every link to a record holds. */
export const recordLinkBy = (method: string, { label, id }: TRecordName): TCallLink => ({ method, params: { label, id } });

/** Returns the call that reads a page of the records of a type, at each level its reader reads. */
const collectionLinkBy = (method: string, label: string): TCallLink => ({ method, params: { query: { label, accessLevel: AccessQuery.all, bound: pageBound(PAGE_ROWS) } } });

/** Returns the refusal of a read of a record the store doesn't hold: an id that is a record's `@id` names the short id, and another id
 *  states the record as unheld, with each record that names it through a declared edge, and the collection of its type as the remedy. */
async function unread(ports: TStaleRecordsPorts, { label, id }: TRecordName): Promise<TRefusedRead> {
	const named = recordOfIri(id);
	if (named !== undefined && recordIri(label, named.id) === id)
		return { refused: { cause: REFUSAL_CAUSE.invalid, field: "id", issue: fullIdIssue(id, named.id) }, remedy: { do: REMEDY.edit, field: "id" } };
	const ref = { persistedAs: label, id };
	const unheld = { cause: REFUSAL_CAUSE.unheld, ref };
	const remedy = typeCollectionRemedy(label);
	// A type that core's in-memory store holds has the records of the feature in progress.
	if (readDeclarationsOf(ports.domains).of(label)?.heldBy === HELD_BY.inMemoryStore) return { refused: { ...unheld, heldWhile: HELD_WHILE.featureRuns }, remedy };
	const namings = await readReferenceNamings(ports, [ref]);
	return "refused" in namings ? namings : { refused: namings.get(addressKey(ref)) ?? unheld, remedy };
}

/** Reads the named record with its edges at each level its call reads, and returns it with what it offers its reader, the terms of its
 *  context under `haibunNs`, or the refusal of a record the read didn't find. */
export async function dereference(ports: TStaleRecordsPorts, record: TRecordName, calls: TRecordCalls, haibunNs: string): Promise<TDereferenced | TRefusedRead> {
	const { store, domains } = ports;
	const { label, id } = record;
	const held = await recordWithEdges(store, label, id, AccessQuery.all);
	if (held === undefined) return await unread(ports, record);
	const read = await withReadStates(ports, record, held);
	const projected = read.vertex;
	const topology = persistedDomainOf(domains, label)?.topology;
	const whole = read.edges.find((edge) => edge.type === LinkRelations.PART_OF.rel)?.target;
	// A part offers the calls of its own fields and its whole's, so a recipient's SendAction offers its whole's activity to its inbox.
	const offered = isPersisted(topology) && topology.links !== undefined ? CallLinksSchema.parse(offeredLinksOf(topology.links, label, id, { ...whole, ...projected })) : {};
	const described = typeDescribedBy(domains, label, projected);
	const replies = isPersisted(topology)
		? Object.entries(topologyEdges(topology)).flatMap(([field, edge]) => (isSubPropertyOf(declaredEdgeRel(label, field, edge), LinkRelations.IN_REPLY_TO.rel) ? [field] : []))
		: [];
	const links: TCallLinks = {
		[RECORD_REL.self]: recordLinkBy(calls.record, record),
		[RECORD_REL.collection]: collectionLinkBy(calls.query, label),
		...(described === undefined ? {} : { [RECORD_REL.describes]: collectionLinkBy(calls.query, described) }),
		...CallLinksSchema.optional().parse(projected._links),
		...offered,
		...calls.changes?.(record, replies),
	};
	// The record refers to the context document by the address its host serves it at, with its ETag, so a reader reads that document once.
	const vertex = { "@context": contextDocumentAddress(haibunNs), ...projected, _links: links };
	// A body is named without its text, so the call on each record an edge names is how a reader that follows calls reads it.
	const edges = read.edges.map((edge) => {
		const reached = edge.target["@type"];
		return typeof reached === "string" && reached !== ""
			? { ...edge, target: { ...edge.target, _links: { [RECORD_REL.self]: recordLinkBy(calls.record, { label: reached, id: readIdOf(edge.target) }) } } }
			: edge;
	});
	return { ...read, edges, vertex, frame: recordFrame(label, read) };
}

/** Returns the JSON-LD document of a dereferenced record, as text. */
export const jsonLdText = (domains: TStaleRecordsPorts["domains"], read: TDereferenced): string => JSON.stringify(recordDocument(partsOfDomains(domains), read));
