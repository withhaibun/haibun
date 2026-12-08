/**
 * An edit of a record a store holds, as each store's write derives it from a unit's parts and what it holds of them: a write that
 * changes a held part of a record whose type states its edits (`THypermediaTopology.edits`) stamps `updated` on the record, so a
 * reader reads that it was edited and when, and where the type keeps its revisions, the write states a `Revision` of each part it
 * changes: the part's earlier fields, at the part's level, naming the part by `revisionOf`. Each store calls it in its one write, so
 * each path that edits a record, a step's, a page's call's and an inbound activity's, is stamped and kept alike.
 */
import { contentAddress } from "../../domains/content-address.js";
import { EDIT_REVISIONS, LinkRelations, REVISION_LABEL } from "../../domains/resources.js";
import type { TRecordName } from "../domains/unit.js";
import { EDGE_TARGET, type TPartDeclaration } from "./edge-declarations.js";
import { changedFields } from "./unit-parts.js";
import type { TLeveledPart } from "./write-levels.js";

/** The field an edit stamps with the time of the write. */
export const UPDATED = LinkRelations.UPDATED.rel;

/** The fields whose change isn't an edit of what a record states: the stamp of an edit, and the level the record is read at, which a
 *  write that publishes the record raises. */
const UNEDITED_FIELDS: ReadonlySet<string> = new Set([UPDATED, LinkRelations.ACCESS_LEVEL.rel]);

/** What an edit reads of a store's write: each part's declaration, the fields the store holds of a part's record, the time of the
 *  write, read only where the write edits a record, and a part the store doesn't hold, as the store's write holds it. */
export type TEditReads<T extends { part: TLeveledPart }> = {
	declarationOf: (label: string) => TPartDeclaration | undefined;
	heldFieldsOf: (held: T) => Readonly<Record<string, unknown>> | undefined;
	unheld: (part: TLeveledPart) => T;
	at: () => string;
};

/** The id of the Revision of a part's earlier fields: the content address of the part's name and its canonical fields, so a write that states the same
 *  earlier fields again names the same Revision regardless of key order. */
export const revisionIdOf = (part: TRecordName, held: Readonly<Record<string, unknown>>): string => contentAddress(REVISION_LABEL, [part.label, part.id, held]);

/** Whether a part is the record's own part. */
const namesRecord = (part: TRecordName, record: TRecordName): boolean => part.label === record.label && part.id === record.id;

/** Returns the fields of a held part that the part changes, apart from its id, the stamp of an edit and its level. */
function editedFieldsOf<T extends { part: TLeveledPart }>(held: T, reads: TEditReads<T>): string[] {
	const fields = reads.heldFieldsOf(held);
	if (fields === undefined) return [];
	const idField = reads.declarationOf(held.part.label)?.id;
	if (idField === undefined) throw new Error(`${held.part.label} isn't a declared type, so a write doesn't read which of its fields identifies a record`);
	return changedFields(held.part, fields, idField).filter((field) => !UNEDITED_FIELDS.has(field));
}

/** The Revision of a held part's earlier fields, written at the part's level. */
function revisionOf<T extends { part: TLeveledPart }>(held: T, reads: TEditReads<T>, at: string): T {
	const fields = reads.heldFieldsOf(held);
	if (fields === undefined) throw new Error(`${held.part.label} "${held.part.id}" isn't held, so a write keeps its earlier fields only once the store holds it`);
	const { label, id } = held.part;
	const revision: TLeveledPart = {
		label: REVISION_LABEL,
		id: revisionIdOf({ label, id }, fields),
		fields: { fields: JSON.stringify(fields), generatedAtTime: at, [LinkRelations.ACCESS_LEVEL.rel]: held.part.fields.accessLevel },
		edges: [{ rel: LinkRelations.REVISION_OF.rel, label, id, target: EDGE_TARGET.reference, replaces: false }],
	};
	return reads.unheld(revision);
}

/**
 * Returns a unit's parts as its write states them where it edits `record`: where the record's type states its edits and the write
 * changes a held part, the record is stamped `updated` at the write's time, and where the type keeps its revisions, a Revision of
 * each changed part follows the parts. Returns the parts unchanged where the type doesn't state its edits, or the write leaves each
 * held part as the store holds it. Throws where the type states its edits and the unit doesn't hold the record's part.
 */
export function editedParts<T extends { part: TLeveledPart }>(record: TRecordName, parts: readonly T[], reads: TEditReads<T>): T[] {
	const edits = reads.declarationOf(record.label)?.edits;
	if (edits === undefined) return [...parts];
	const changed = parts.filter((held) => editedFieldsOf(held, reads).length > 0);
	if (changed.length === 0) return [...parts];
	if (!parts.some(({ part }) => namesRecord(part, record)))
		throw new Error(`the write of ${record.label} "${record.id}" doesn't hold the record's part, so it doesn't stamp the record's edit`);
	const at = reads.at();
	const stamp = (held: T): T => ({ ...held, part: { ...held.part, fields: { ...held.part.fields, [UPDATED]: at } } });
	const stamped = parts.map((held) => (namesRecord(held.part, record) ? stamp(held) : held));
	return edits.revisions === EDIT_REVISIONS.kept ? [...stamped, ...changed.map((held) => revisionOf(held, reads, at))] : stamped;
}
