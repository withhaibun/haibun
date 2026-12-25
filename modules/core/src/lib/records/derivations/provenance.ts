/**
 * The provenance every store states for each record a unit writes: the record of the activity in progress, whose performer is who writes. A
 * record's first write links that activity through `prov:wasGeneratedBy`, and each later write of a version links it through `hbn:wasRevisedBy`
 * in place of the write before it. No caller states either relation (`leavesWriterOut`). A record of an imported document keeps what its own store states
 * generated it, and links the activity that wrote it here through `hbn:wasRevisedBy`. A copy of a record of another store of this instance keeps both links as that store states them.
 */
import { LinkRelations, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { copiesRecords, heldWhenCarried, keepsRecords, leavesWriterOut } from "../domains/engine-writes.js";
import { ChangedSinceRead, type TRecordName } from "../domains/unit.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import { editedParts, namesRecord, writesVersion, type TEditReads } from "./record-edits.js";
import type { TPart, TStatesProvenance, TUnitEdge } from "./unit-parts.js";

const GENERATED_BY = LinkRelations.WAS_GENERATED_BY.rel;

/** Returns how a store that links each record to the activity `activity` returns derives a unit's parts. */
export const provenanceBy = (activity: () => string): NonNullable<TStatesProvenance> => ({ activity, leavesWriterOut, keepsRecords });

/** Whether a part keeps what its own store states generated its record, as a document's record does. */
const keepsItsGeneration = ({ edges }: TPart): boolean => edges.some(({ rel }) => rel === GENERATED_BY);

/**
 * Returns a unit's parts as a store that holds them as their record writes them: edited (`editedParts`), and each version they write linked to
 * the activity `activity` returns. A unit that writes a version of any of its parts writes one of its held record, whose content its parts are.
 * A part that names a record by its id alone is a reference, so it doesn't take the link. Neither does the record of an activity of this instance, nor what an
 * activity's record owns: the record states who performed it, and a link from its own Body would hold it past its retention as a citation does. The record of an
 * activity that another instance recorded takes the link, so a reader tells the two apart (`isOwnActivity`).
 */
// C-DECISION: a record names the writer of its first version and of its latest, and each Revision of a type that keeps them names the edit that kept it. A store holds no other version, so
// a link to each writer between them would add a link for every write of a record that a ticker writes for as long as it runs.
// C-DECISION: a version is a record's fields, as `versionOf` reads it, so a write that only adds an edge to a held record isn't stated as its latest writer.
export function writtenParts<T extends { part: TPart }>(record: TRecordName, parts: readonly T[], activity: () => string, reads: TEditReads<T>): T[] {
	const edited = editedParts(record, parts, reads);
	const writes = new Set(edited.filter((held) => writesVersion(held, reads)));
	const isActivity = record.label === SEQ_PATH_LABEL;
	const heldBefore = isActivity ? heldWhenCarried(record.id) : undefined;
	if (copiesRecords() || (isActivity && heldBefore === undefined) || writes.size === 0) return edited;
	const wroteIt = activity();
	return edited.map((written) => {
		const { part } = written;
		const held = reads.heldOf(written) !== undefined;
		const isRecord = namesRecord(part, record);
		// The write was allowed as one of an activity the store didn't hold, and another caller wrote that activity since.
		if (isActivity && isRecord && held && heldBefore === false) throw new ChangedSinceRead(record, { read: null });
		if (isActivity ? !isRecord : !(writes.has(written) || isRecord)) return written;
		const [rel, replaces] = held || keepsItsGeneration(part) ? [LinkRelations.WAS_REVISED_BY.rel, true] : [GENERATED_BY, false];
		const link: TUnitEdge = { rel, label: SEQ_PATH_LABEL, id: wroteIt, target: EDGE_TARGET.reference, replaces };
		return { ...written, part: { ...part, edges: [...part.edges, link] } };
	});
}
