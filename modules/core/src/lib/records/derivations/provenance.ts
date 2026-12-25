/**
 * The provenance every store states for each record a unit writes: the record of the activity in progress, whose performer is who writes. A
 * record's first write links that activity through `prov:wasGeneratedBy`, and each later write of a version links it through `hbn:wasRevisedBy`
 * in place of the write before it. Each write that comes from a model's turn also links the model's influence through `prov:qualifiedInfluence`, which every later
 * write keeps. No caller states one of these relations (`leavesWriterOut`). A record of an imported document keeps what its own store states
 * generated and influenced it, and links the activity that wrote it here through `hbn:wasRevisedBy`. A copy of a record of another store of this instance keeps each link as that store states it.
 */
import { turnTaken } from "../../domains/capability-context.js";
import { INFLUENCE_LABEL, LinkRelations, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { carriesDocument, copiesRecords, heldWhenCarried, keepsRecords, leavesWriterOut } from "../domains/engine-writes.js";
import { INFLUENCE_FIELD } from "../domains/influence.js";
import { influencesOf, UNSTATED_INFLUENCE, type TStatedInfluence } from "./stated-influences.js";
import { ChangedSinceRead, type TRecordName } from "../domains/unit.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import { editedParts, namesRecord, writesVersion, type TEditReads } from "./record-edits.js";
import { statesOnlyId, type TPart, type TStatesProvenance, type TUnitEdge } from "./unit-parts.js";

const GENERATED_BY = LinkRelations.WAS_GENERATED_BY.rel;
const INFLUENCED_BY = LinkRelations.QUALIFIED_INFLUENCE.rel;

/** Returns how a store that links each record to the activity `activity` returns derives a unit's parts. */
export const provenanceBy = (activity: () => string): NonNullable<TStatesProvenance> => ({ activity, leavesWriterOut, keepsRecords });

/** Whether a part keeps what its own store states generated its record, as a document's record does. */
const keepsItsGeneration = ({ edges }: TPart): boolean => edges.some(({ rel }) => rel === GENERATED_BY);

/** Returns the influences that the write in progress links: that of each model whose turn it comes from, and the one that each record of a document takes. */
export const influencesOfWrite = (): readonly TStatedInfluence[] => [...influencesOf(turnTaken()), ...(carriesDocument() ? [UNSTATED_INFLUENCE] : [])];

/** Returns the parts that write the records of `influences`, first held at the time `at` returns, which a store writes where it doesn't hold them. */
export const influenceParts = (influences: readonly TStatedInfluence[], at: () => string): TPart[] =>
	influences.map(({ id, ...stated }) => ({ label: INFLUENCE_LABEL, id, fields: { ...stated, [INFLUENCE_FIELD.generatedAtTime]: at() }, edges: [] }));

/**
 * Returns a unit's parts as a store that holds them as their record writes them: edited (`editedParts`), and linked to what wrote them.
 *
 * Each version they write links the activity `activity` returns. A unit that writes a version of any of its parts writes one of its held record, whose content its parts are.
 * A part that names a record by its id alone is a reference, so it doesn't take a link. Neither does the record of an activity of this instance, nor what an
 * activity's record owns, take the link to an activity: the record states who performed it, and a link from its own Body would hold it past its retention as a citation does. The record of an
 * activity that another instance recorded takes the link, so a reader tells the two apart (`isOwnActivity`).
 *
 * Each part a write changes, its edges alone included, and the record it is part of link the influence of each model whose turn the write comes from, beside those the store holds. A part
 * that a document states links `UNSTATED_INFLUENCE` beside those the document states.
 */
// C-DECISION: a record names the writer of its first version and of its latest, and each Revision of a type that keeps them names the edit that kept it. A store holds no other version, so
// a link to each writer between them would add a link for every write of a record that a ticker writes for as long as it runs. A record links one influence for each model and level, so
// each model that took part between them stays stated.
// C-DECISION: a version is a record's fields, as `versionOf` reads it, so a write that only adds an edge to a held record isn't stated as its latest writer. A model that adds one took part in
// what the record states, so its influence is.
// C-DECISION: an influence's own record links nothing that wrote it. It states a model and a level that many turns share, and the first of them is no more its writer than a later one.
export function writtenParts<T extends { part: TPart }>(record: TRecordName, parts: readonly T[], activity: () => string, reads: TEditReads<T>): T[] {
	const edited = editedParts(record, parts, reads);
	if (copiesRecords() || record.label === INFLUENCE_LABEL) return edited;
	const isHeld = (written: T): boolean => reads.heldOf(written) !== undefined;
	const changed = new Set(edited.filter((written) => (isHeld(written) ? !reads.restates(written) : written.part.edges.length > 0 || !statesOnlyId(written.part))));
	const ofVersion = activityLinks(record, edited, activity, reads);
	const influences = influencesOf(turnTaken());
	return edited.map((written) => {
		const { part } = written;
		const takes = changed.has(written) || (changed.size > 0 && isHeld(written) && namesRecord(part, record));
		const takesPart = takes ? [...influences, ...(!isHeld(written) && carriesDocument() ? [UNSTATED_INFLUENCE] : [])] : [];
		const isStated = ({ id }: TStatedInfluence): boolean => part.edges.some((edge) => edge.rel === INFLUENCED_BY && edge.id === id);
		const links = [...ofVersion(written), ...takesPart.filter((influence) => !isStated(influence)).map(influenceLink)];
		return links.length === 0 ? written : { ...written, part: { ...part, edges: [...part.edges, ...links] } };
	});
}

const influenceLink = ({ id }: TStatedInfluence): TUnitEdge => ({ rel: INFLUENCED_BY, label: INFLUENCE_LABEL, id, target: EDGE_TARGET.reference, replaces: false });

/** Returns the link to the activity `activity` returns that each part of a unit's write of `record` takes, or none where it takes none. */
function activityLinks<T extends { part: TPart }>(record: TRecordName, edited: readonly T[], activity: () => string, reads: TEditReads<T>): (written: T) => readonly TUnitEdge[] {
	const writes = new Set(edited.filter((held) => writesVersion(held, reads)));
	const isActivity = record.label === SEQ_PATH_LABEL;
	const heldBefore = isActivity ? heldWhenCarried(record) : undefined;
	if ((isActivity && heldBefore === undefined) || writes.size === 0) return () => [];
	const wroteIt = activity();
	return (written) => {
		const { part } = written;
		const held = reads.heldOf(written) !== undefined;
		const isRecord = namesRecord(part, record);
		// The write was allowed as one of an activity the store didn't hold, and another caller wrote that activity since.
		if (isActivity && isRecord && held && heldBefore === false) throw new ChangedSinceRead(record, { read: null });
		if (isActivity ? !isRecord : !(writes.has(written) || isRecord)) return [];
		const [rel, replaces] = held || keepsItsGeneration(part) ? [LinkRelations.WAS_REVISED_BY.rel, true] : [GENERATED_BY, false];
		return [{ rel, label: SEQ_PATH_LABEL, id: wroteIt, target: EDGE_TARGET.reference, replaces }];
	};
}
