/**
 * An edit of a record a store holds, as each store's write derives it from a unit's parts and what it holds of them: a write that
 * changes a held part of a record whose type keeps its revisions (`THypermediaTopology.keepsRevisions`) stamps `updated` on the record,
 * so a reader reads that it was edited and when, and states a `Revision` of each part it changes: the part's earlier fields, naming the
 * part by `revisionOf`, at the more restricted of the level the store held the part at and the level the write gives it, so an edit
 * that opens a record doesn't open its earlier text. A write that changes a record of a type whose records are written once
 * (`THypermediaTopology.writtenOnce`) is refused. Each store calls it in its one write, so each path that edits a record, a step's,
 * a page's call's and an inbound activity's, is stamped, kept and refused alike.
 */
import { contentAddress } from "../../domains/content-address.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { type AccessLevel, LinkRelations, moreRestricted, REVISION_LABEL } from "../../domains/resources.js";
import { refusalError } from "../../transport/domains/rpc-wire.js";
import type { TRecordName } from "../domains/unit.js";
import { EDGE_TARGET, type TPartDeclaration } from "./edge-declarations.js";
import { changedFields, statesOnlyId, UNDECLARED_ID_FIELD, type TPart } from "./unit-parts.js";

/** The field an edit stamps with the time of the write. */
export const UPDATED = LinkRelations.UPDATED.rel;

/** The fields whose change isn't an edit of what a record states: the stamp of an edit, the level the record is read at, which a write
 *  that publishes the record raises, and the step that wrote the record, which a dispatch of a step cell states again. */
const UNEDITED_FIELDS: ReadonlySet<string> = new Set([UPDATED, LinkRelations.ACCESS_LEVEL.rel, LinkRelations.SEQ_PATH.rel]);

/** What an edit reads of a store's write: each part's declaration, the fields and the level the store holds a part's record at, whether a part changes them, the time
 *  of the write, read only where the write edits a record, and a part the store doesn't hold, as the store's write holds it. */
export type TEditReads<T extends { part: TPart }> = {
	declarationOf: (label: string) => TPartDeclaration | undefined;
	heldOf: (held: T) => { readonly fields: Readonly<Record<string, unknown>>; readonly level: AccessLevel } | undefined;
	/** Whether a part the store holds states its fields and its edges as the store holds them, so its write leaves them. */
	restates: (held: T) => boolean;
	unheld: (part: TPart) => T;
	at: () => string;
};

/** The id of the Revision of a part's earlier fields, `held` until the edit at the time `at`: the content address of the part's name, the
 *  time and the canonical fields, so the id doesn't depend on the fields' order, and a part whose fields return to an earlier state has a
 *  Revision of each. */
export const revisionIdOf = (part: TRecordName, held: Readonly<Record<string, unknown>>, at: string): string => contentAddress(REVISION_LABEL, [part.label, part.id, at, held]);

/** Whether a part is the record's own part. */
export const namesRecord = (part: TRecordName, record: TRecordName): boolean => part.label === record.label && part.id === record.id;

/** Returns the fields of a held part that the part changes, apart from its id. */
function changedFieldsOf<T extends { part: TPart }>(held: T, reads: TEditReads<T>): string[] {
	const earlier = reads.heldOf(held);
	if (earlier === undefined) return [];
	const declaration = reads.declarationOf(held.part.label);
	return changedFields(held.part, earlier.fields, declaration === undefined ? UNDECLARED_ID_FIELD : declaration.id);
}

/** Returns the changed fields of a held part (`changedFieldsOf`) apart from the stamp of an edit and its level. */
const editedFieldsOf = <T extends { part: TPart }>(held: T, reads: TEditReads<T>): string[] => changedFieldsOf(held, reads).filter((field) => !UNEDITED_FIELDS.has(field));

/** Whether the write of a part leaves a version of its record that the store didn't hold: a record's first, or one whose fields differ. */
export const writesVersion = <T extends { part: TPart }>(written: T, reads: TEditReads<T>): boolean =>
	reads.heldOf(written) === undefined ? !statesOnlyId(written.part) : changedFieldsOf(written, reads).length > 0;

/** The Revision of a held part's earlier fields, read no more widely than they were, nor than the part is once it is written. */
function revisionOf<T extends { part: TPart }>(held: T, reads: TEditReads<T>, at: string): T {
	const earlier = reads.heldOf(held);
	if (earlier === undefined) throw new Error(`the ${held.part.label} "${held.part.id}" isn't in the store yet, so it has no earlier fields to save as a revision`);
	const { label, id } = held.part;
	const revision: TPart = {
		label: REVISION_LABEL,
		id: revisionIdOf({ label, id }, earlier.fields, at),
		fields: { fields: JSON.stringify(earlier.fields), generatedAtTime: at, accessLevel: moreRestricted(held.part.fields.accessLevel, earlier.level) },
		edges: [{ rel: LinkRelations.REVISION_OF.rel, label, id, target: EDGE_TARGET.reference, replaces: false }],
	};
	return reads.unheld(revision);
}

/** Why a write that changes a record of a type whose records are written once is refused. */
export const WRITTEN_ONCE_ISSUE = "written-once";
/** The refusal of a write that states another value of the fields `fields` than the record `name` was written with. */
export const writtenOnceRefusal = ({ label, id }: TRecordName, fields: readonly string[]): string =>
	`the ${label} "${id}" isn't changed once it is written, and this write states another ${fields.join(" and ")}. Write another record`;

/** Returns `held` as a write of it leaves it where its type's records are written once: with the time it was first written at. Refuses a write that changes
 *  another of its fields, or that opens it to more readers. */
function writtenOnce<T extends { part: TPart }>(held: T, reads: TEditReads<T>): T {
	const earlier = reads.declarationOf(held.part.label)?.writtenOnce === true ? reads.heldOf(held) : undefined;
	if (earlier === undefined) return held;
	const time = LinkRelations.GENERATED_AT_TIME.rel;
	const { accessLevel } = held.part.fields;
	const opened = moreRestricted(accessLevel, earlier.level) === accessLevel ? [] : [LinkRelations.ACCESS_LEVEL.rel];
	const [changed, ...others] = [...editedFieldsOf(held, reads).filter((field) => field !== time), ...opened];
	if (changed !== undefined) throw refusalError(fieldRefusal(changed, WRITTEN_ONCE_ISSUE), writtenOnceRefusal(held.part, [changed, ...others]));
	return held.part.fields[time] === undefined ? held : { ...held, part: { ...held.part, fields: { ...held.part.fields, [time]: earlier.fields[time] } } };
}

/**
 * Returns a unit's parts as its write states them where it edits `record`: where the record's type keeps its revisions and the write
 * changes a held part, the record is stamped `updated` at the write's time, and a Revision of each changed part follows the parts.
 * Returns the parts unchanged where the type doesn't keep its revisions, or the write leaves each held part as the store holds it.
 * Throws where the type keeps its revisions and the unit doesn't hold the record's part, or where the write changes a record that is written once.
 */
export function editedParts<T extends { part: TPart }>(record: TRecordName, stated: readonly T[], reads: TEditReads<T>): T[] {
	const parts = stated.map((held) => writtenOnce(held, reads));
	if (reads.declarationOf(record.label)?.keepsRevisions !== true) return [...parts];
	const changed = parts.filter((held) => editedFieldsOf(held, reads).length > 0);
	if (changed.length === 0) return [...parts];
	if (!parts.some(({ part }) => namesRecord(part, record)))
		throw new Error(`the write of the ${record.label} "${record.id}" doesn't include the record itself among its parts, so the time of the edit can't be set on it`);
	const at = reads.at();
	const stamp = (held: T): T => ({ ...held, part: { ...held.part, fields: { ...held.part.fields, [UPDATED]: at } } });
	return [...parts.map((held) => (namesRecord(held.part, record) ? stamp(held) : held)), ...changed.map((held) => revisionOf(held, reads, at))];
}
