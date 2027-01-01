/**
 * The records that a record's own fields name. A field under the key of an edge that reaches declared types holds the ids of the records the edge reaches. A read
 * leaves out an edge to a record its caller doesn't read, and leaves the id out of the field by the function here, so nothing it states names that record.
 */
import type { TRecordName } from "../domains/unit.js";
import { type TReadable, readsEveryRecord } from "../../domains/readable.js";
import type { TPartDeclaration } from "./edge-declarations.js";

/** A record a field names: the field, which is its edge's relation, and the type and the id of the record. */
export type TNamedByField = TRecordName & { readonly rel: string };

/** Returns the types that the ids a field holds are ids of: those its edge reaches, and none for a field that isn't an edge's or whose edge reaches a
 *  record of any type, whose value is an IRI. */
export const typesNamedBy = (declaration: Pick<TPartDeclaration, "edges"> | undefined, field: string): readonly string[] => declaration?.edges[field]?.ranges ?? [];

/** Returns each record that the fields of a record name, once for each type its field's edge reaches. */
export const recordsNamedIn = (fields: Readonly<Record<string, unknown>>, declaration: Pick<TPartDeclaration, "edges"> | undefined): TNamedByField[] =>
	Object.entries(fields).flatMap(([rel, held]) => {
		const types = typesNamedBy(declaration, rel);
		return types.length === 0 ? [] : [held].flat().flatMap((id) => (typeof id === "string" ? types.map((label) => ({ rel, label, id })) : []));
	});

/**
 * Returns a record's fields as a reader of the records `reaches` states reads them: each field that names records without the id of a record for which `reads` doesn't
 * hold. A reader of every record reads each field as it is held.
 */
// C-DECISION: a field that names one record is left out where its record isn't read, also where the type requires it, and the record is returned with its other fields.
// Leaving the record out would hide each unrestricted credential, attestation and status list of a principal that is confidential. A typed read, which returns
// a record whole, refuses one (`typedRecord`): a caller that received nothing would write the record again as one the store doesn't hold.
// C-DECISION: a list that names no record the caller reads is left out where the type doesn't require it, and is empty where the type does, also where the
// record holds an empty list. A list without a hidden id and one that never held an id then read alike.
// C-DECISION: an id whose record no store holds stays, as its edge does, so an email states the message it responds to where that message was never retrieved.
export function fieldsRead(
	reaches: TReadable<unknown, unknown>,
	fields: Readonly<Record<string, unknown>>,
	declaration: Pick<TPartDeclaration, "edges" | "required"> | undefined,
	reads: (named: TNamedByField) => boolean,
): Record<string, unknown> {
	if (readsEveryRecord(reaches)) return { ...fields };
	return Object.fromEntries(
		Object.entries(fields).flatMap(([rel, held]) => {
			const types = typesNamedBy(declaration, rel);
			if (types.length === 0) return [[rel, held]];
			const isRead = (id: unknown): boolean => typeof id !== "string" || types.every((label) => reads({ rel, label, id }));
			if (!Array.isArray(held)) return isRead(held) ? [[rel, held]] : [];
			const read = held.filter(isRead);
			return read.length > 0 || declaration?.required.has(rel) === true ? [[rel, read]] : [];
		}),
	);
}

/** Returns what `fieldsRead` asks of a record whose store holds an edge beside each id its fields hold: whether one of `edges`, the edges the reader reads, reaches the
 *  record a field names. */
export const namedByEdges =
	(edges: ReadonlyArray<{ readonly rel: string; readonly id: string }>) =>
	({ rel, id }: TNamedByField): boolean =>
		edges.some((edge) => edge.rel === rel && edge.id === id);

/** Returns the fields of a type that name records and that its schema requires. A record a read returns lacks one of them where its caller doesn't read the record it names. */
export const requiredReferencesOf = (declaration: Pick<TPartDeclaration, "edges" | "required"> | undefined): string[] =>
	declaration === undefined ? [] : [...declaration.required].filter((field) => typesNamedBy(declaration, field).length > 0);
