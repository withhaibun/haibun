/**
 * A record's IRI, which its JSON-LD `@id` states and its N3 individual expands: the records' prefix, its type's label in lower
 * case, a slash and its id, with the label and the id each percent-encoded as an RFC 3986 path segment. The served @context binds the prefix to the records'
 * namespace, `<origin>/records/`, so the IRI expands to the address its instance serves the record at.
 */
import type { THypermediaTopology } from "../../domains/domain-topology.js";
import { itemAt } from "../../domains/item-at.js";
import { RECORD_REL } from "../../domains/call-links.js";
import { RECORD_PREFIX, recordsAt, type TRecordNamespace } from "../../domains/resource-identity.js";
import { pathSegment, segmentText, webOriginOf } from "../../domains/web-address.js";

/** The path of a record under its namespace: a label in lower case and an id, each of unreserved characters and percent-encoded octets. */
const RECORD_PATH = /^((?:[\w.~-]|%[\dA-F]{2})+)\/((?:[\w.~-]|%[\dA-F]{2})+)$/;
const RECORD_CURIE = `${RECORD_PREFIX}:`;

/** Returns the path of a record under its namespace, which its short IRI and its address both end with. */
const recordPath = (label: string, id: string): string => `${pathSegment(label.toLowerCase())}/${pathSegment(id)}`;

/** Returns a record's IRI under the records' prefix, from its type's label and its id. */
export const recordIri = (label: string, id: string): string => `${RECORD_CURIE}${recordPath(label, id)}`;

/** Returns the address the instance whose records are `records` serves a record at, which its IRI expands to. */
export const recordAddress = (records: TRecordNamespace, label: string, id: string): string => `${records.namespace}${recordPath(label, id)}`;

/** Returns the address the instance whose records are `records` lists the records of a type at, which each of their addresses is below. */
export const recordListAddress = (records: TRecordNamespace, label: string): string => `${records.namespace}${pathSegment(label.toLowerCase())}`;

/** Whether a type's records link the file they hold, which an instance serves below each record's address. */
export const linksContent = ({ links }: Pick<THypermediaTopology, "links">): boolean => links?.[RECORD_REL.content] !== undefined;

/** Returns the address of the file a record holds, which an instance serves below the record's own address, `address`. */
export const contentAddressOf = (address: string): string => `${address}/${RECORD_REL.content}`;

/** Whether a record of the id has an address. An id of one or two dots has none: a URL parser removes a path segment of dots, even where it is
 *  percent-encoded (RFC 3986 §5.2.4), and then asks for another address. */
export const hasRecordAddress = (id: string): boolean => id !== "." && id !== "..";

/** The lower-case label and the id of a record, as its IRI or its address states them. */
export type TRecordOfIri = { lowerLabel: string; id: string };

/** Returns the record whose path under its namespace is `path`, or undefined where it isn't a record's path. */
function recordOfPath(path: string): TRecordOfIri | undefined {
	const named = RECORD_PATH.exec(path);
	const [lowerLabel, id] = named === null ? [] : [segmentText(itemAt(named, 1)), segmentText(itemAt(named, 2))];
	return lowerLabel === undefined || id === undefined ? undefined : { lowerLabel, id };
}

/** Returns the lower-case label and the id a record's IRI states, which reverses recordIri, or undefined where the value isn't a
 *  record's IRI, as a record's `@id` that another source states may not be. */
export const recordOfIri = (iri: unknown): TRecordOfIri | undefined =>
	typeof iri === "string" && iri.startsWith(RECORD_CURIE) ? recordOfPath(iri.slice(RECORD_CURIE.length)) : undefined;

/** Returns the lower-case label and the id of the record `address` serves on the instance whose records are `records`, which reverses
 *  recordAddress, or undefined where it isn't the address of one of its records. */
export const recordOfAddress = (records: TRecordNamespace, address: string): TRecordOfIri | undefined =>
	address.startsWith(records.namespace) ? recordOfPath(address.slice(records.namespace.length)) : undefined;

/** Returns the record that `address` serves on whichever instance has it, with the namespace of that instance's records, or undefined where it isn't
 *  a record's address, as an address of another site or an id of another scheme isn't. */
export function recordServedAt(address: string): (TRecordOfIri & { records: TRecordNamespace }) | undefined {
	const origin = webOriginOf(address);
	if (origin === undefined) return undefined;
	const records = recordsAt(origin);
	const named = recordOfAddress(records, address);
	return named === undefined ? undefined : { ...named, records };
}

/** Returns the id a read record's `@id` states. Every store states each record it reads with its record IRI, which holds the
 *  value of the id field the record's type names. Throws where the `@id` isn't a record IRI. */
export function readIdOf(record: Readonly<Record<string, unknown>>): string {
	const named = recordOfIri(record["@id"]);
	if (named === undefined) throw new Error(`a record that was read has the @id ${JSON.stringify(record["@id"])}, which isn't a record IRI`);
	return named.id;
}

/** Returns the id a record a page holds states: the id its record IRI holds where the instance served the record, else its `@id`, which is
 *  the record's id where the page holds a record the instance didn't serve (servedIdOf). */
export function heldIdOf(record: Readonly<Record<string, unknown>>): string {
	const stated = record["@id"];
	if (typeof stated !== "string") throw new Error(`a record that was read has the @id ${JSON.stringify(stated)}, which isn't a string`);
	return recordOfIri(stated)?.id ?? stated;
}
