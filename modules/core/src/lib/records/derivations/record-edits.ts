/**
 * What an edit of a record a store holds leaves of the record's earlier state, and what a record that is written once refuses. A write that changes a held part of a record whose type
 * keeps its revisions (`THypermediaTopology.keepsRevisions`) states a `Revision` of each part it changes: the part's earlier fields, naming the part by `revisionOf`, at the more
 * restricted of the level the store held the part at and the level the write gives it, so an edit that opens a record doesn't open its earlier text. `RecordChanges` applies them to
 * every write, so each path that edits a record, a step's, a page's call's and an inbound activity's, is stamped, kept and refused alike.
 */
import { idFromRecord } from "./record-id.js";
import { LinkRelations, moreRestricted, REVISION_LABEL } from "../../domains/resources.js";
import type { TRecordName } from "../domains/unit.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import type { THeldContent, TPart } from "./unit-parts.js";

/** The field an edit stamps with the time of the write. */
export const UPDATED = LinkRelations.UPDATED.rel;

/** The fields whose change isn't an edit of what a record states: the stamp of an edit, the level the record is read at, which a write
 *  that publishes the record raises, and the step that wrote the record, which a dispatch of a step cell states again. */
export const UNEDITED_FIELDS: ReadonlySet<string> = new Set([UPDATED, LinkRelations.ACCESS_LEVEL.rel, LinkRelations.SEQ_PATH.rel]);

/** The id of the Revision of a part's earlier fields, `held` until the edit at the time `at`: the content address of the part's name, the
 *  time and the canonical fields, so the id doesn't depend on the fields' order, and a part whose fields return to an earlier state has a
 *  Revision of each. */
export const revisionIdOf = (part: TRecordName, held: Readonly<Record<string, unknown>>, at: string): string => idFromRecord(REVISION_LABEL, part, at, held);

/** The Revision of a part's earlier fields, read no more widely than they were, nor than the part is once it is written. */
export const revisionOf = ({ label, id, fields }: TPart, held: Pick<THeldContent, "fields" | "level">, at: string): TPart => ({
	label: REVISION_LABEL,
	id: revisionIdOf({ label, id }, held.fields, at),
	fields: { fields: JSON.stringify(held.fields), generatedAtTime: at, accessLevel: moreRestricted(fields.accessLevel, held.level) },
	edges: [{ rel: LinkRelations.REVISION_OF.rel, label, id, target: EDGE_TARGET.reference, replaces: false }],
});

/** Why a write that changes a record of a type whose records are written once is refused. */
export const WRITTEN_ONCE_ISSUE = "written-once";
/** Why a write that names a held record by its fields is refused where the record states others. */
export const HELD_OTHERWISE_ISSUE = "held-otherwise";
/** The refusal of a write whose `field` is one of those that give it the id of the record `name`, which the store holds with another. */
export const heldOtherwiseRefusal = ({ label, id }: TRecordName, field: string): string =>
	`the ${field} of this ${label} gives it the id "${id}", and the ${label} held under that id doesn't state the same ${field}, so it is another record. Remove that record, or write to it by its id`;

/** The refusal of a write that changes `keys`, the fields and the relations of the record `name` or of what it owns, from what the record was written with. */
export const writtenOnceRefusal = ({ label, id }: TRecordName, keys: readonly string[]): string =>
	`the ${label} "${id}" isn't changed once it is written, and this write states another ${keys.join(" and ")}. Write another record`;
