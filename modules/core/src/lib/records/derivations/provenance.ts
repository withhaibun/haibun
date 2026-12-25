/**
 * The provenance every store states for each record a unit writes: the record of the activity in progress, whose performer is who writes. A
 * record's first write links that activity through `prov:wasGeneratedBy`, and each later write of a version links it through `hbn:wasRevisedBy`
 * in place of the write before it. A record that states what else generated it, such as an imported record or a row a reading extracted, keeps
 * that statement and links the activity that wrote it here through `hbn:wasRevisedBy`, so no statement of a caller's stands in for its writer.
 */
import { LinkRelations, SEQ_PATH_LABEL } from "../../domains/resources.js";
import type { TRecordName } from "../domains/unit.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import { editedParts, namesRecord, writesVersion, type TEditReads } from "./record-edits.js";
import type { TPart, TUnitEdge } from "./unit-parts.js";

const GENERATED_BY = LinkRelations.WAS_GENERATED_BY.rel;

/** Whether a part states what generated its record. */
const statesGeneration = ({ fields, edges }: TPart): boolean => GENERATED_BY in fields || edges.some(({ rel }) => rel === GENERATED_BY);

/** Whether a part states that the activity `step` names generated its record, as a fact and a variable do. */
const generatedIn = ({ edges }: TPart, step: string): boolean => edges.some(({ rel, label, id }) => rel === GENERATED_BY && label === SEQ_PATH_LABEL && id === step);

/**
 * Returns a unit's parts as a store that holds them as their record writes them: edited (`editedParts`), and each version they write linked to
 * the activity `activity` returns. A unit that writes a version of any of its parts writes one of its held record, whose content its parts are.
 * A part that names a record by its id alone is a reference, so it doesn't take the link. Neither does an activity's own record, nor what that
 * record owns: the record states who performed it, and a link from its own Body would hold it past its retention as a citation does.
 */
// C-DECISION: a record names the writer of its first version and of its latest, and each Revision of a type that keeps them names the edit that kept it. A store holds no other version, so
// a link to each writer between them would add a link for every write of a record that a ticker writes for as long as it runs.
// C-DECISION: a version is a record's fields, as `versionOf` reads it, so a write that only adds an edge to a held record isn't stated as its latest writer.
export function writtenParts<T extends { part: TPart }>(record: TRecordName, parts: readonly T[], activity: () => string, reads: TEditReads<T>): T[] {
	const edited = editedParts(record, parts, reads);
	const writes = new Set(edited.filter((held) => writesVersion(held, reads)));
	if (record.label === SEQ_PATH_LABEL || writes.size === 0) return edited;
	const wroteIt = activity();
	return edited.map((written) => {
		const { part } = written;
		if (generatedIn(part, wroteIt) || !(writes.has(written) || namesRecord(part, record))) return written;
		const [rel, replaces] = reads.heldOf(written) === undefined && !statesGeneration(part) ? [GENERATED_BY, false] : [LinkRelations.WAS_REVISED_BY.rel, true];
		const link: TUnitEdge = { rel, label: SEQ_PATH_LABEL, id: wroteIt, target: EDGE_TARGET.reference, replaces };
		return { ...written, part: { ...part, edges: [...part.edges, link] } };
	});
}
