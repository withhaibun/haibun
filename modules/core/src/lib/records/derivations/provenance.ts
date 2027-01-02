/**
 * The provenance every store states for each record a unit writes: the record of the activity in progress, whose performer is who writes. A
 * record's first write links that activity through `prov:wasGeneratedBy`, and each later write that changes the record (`RecordChanges`) links it through `hbn:wasRevisedBy`
 * in place of the write before it. Each write that comes from a model's turn also links the model's influence through `prov:qualifiedInfluence`, which every later
 * write keeps. No caller states one of these relations (`leavesWriterOut`). A record of an imported document keeps what its own store states
 * generated and influenced it, and links the activity that wrote it here through `hbn:wasRevisedBy`. A copy of a record of another store of this instance keeps each link as that store states it.
 */
import { turnTaken } from "../../domains/capability-context.js";
import { INFLUENCE_LABEL, LinkRelations, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { carriesDocument, copiesRecords, keepsRecords, leavesWriterOut } from "../domains/engine-writes.js";
import { INFLUENCE_FIELD } from "../domains/influence.js";
import { influencesOf, UNSTATED_INFLUENCE, type TStatedInfluence } from "./stated-influences.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import type { TPart, TStatesProvenance, TUnitEdge } from "./unit-parts.js";

const GENERATED_BY = LinkRelations.WAS_GENERATED_BY.rel;
const INFLUENCED_BY = LinkRelations.QUALIFIED_INFLUENCE.rel;

/** Returns how a store that links each record to the activity `activity` returns derives a unit's parts. */
export const provenanceBy = (activity: () => string): NonNullable<TStatesProvenance> => ({ activity, leavesWriterOut, keepsRecords, copiesRecords });

/** Whether a part keeps what its own store states generated its record, as a document's record does. */
export const keepsItsGeneration = ({ edges }: TPart): boolean => edges.some(({ rel }) => rel === GENERATED_BY);

/** Returns the influences that the write in progress links: that of each model whose turn it comes from, and the one that each record of a document takes. */
export const influencesOfWrite = (): readonly TStatedInfluence[] => [...influencesOf(turnTaken()), ...(carriesDocument() ? [UNSTATED_INFLUENCE] : [])];

/** Returns the parts that write the records of `influences`, first held at the time `at` returns, which a store writes where it doesn't hold them. */
export const influenceParts = (influences: readonly TStatedInfluence[], at: () => string): TPart[] =>
	influences.map(({ id, ...stated }) => ({ label: INFLUENCE_LABEL, id, fields: { ...stated, [INFLUENCE_FIELD.generatedAtTime]: at() }, edges: [] }));

const influenceLink = ({ id }: TStatedInfluence): TUnitEdge => ({ rel: INFLUENCED_BY, label: INFLUENCE_LABEL, id, target: EDGE_TARGET.reference, replaces: false });

/** Returns the links from a changed part to the influences that the write in progress states of it, beside those the part states. A part that a document states and the store doesn't hold
 *  links `UNSTATED_INFLUENCE` as well. */
export function influenceLinks({ edges }: TPart, held: boolean): TUnitEdge[] {
	const taken = [...influencesOf(turnTaken()), ...(!held && carriesDocument() ? [UNSTATED_INFLUENCE] : [])];
	return taken.filter(({ id }) => !edges.some((edge) => edge.rel === INFLUENCED_BY && edge.id === id)).map(influenceLink);
}

/** Returns the link from a record to the activity `id` that writes it: as the one that revised it, in place of the one before, where `revises` is set, and else as the one that generated it. */
export function activityLink(id: string, revises: boolean): TUnitEdge {
	const [rel, replaces] = revises ? [LinkRelations.WAS_REVISED_BY.rel, true] : [GENERATED_BY, false];
	return { rel, label: SEQ_PATH_LABEL, id, target: EDGE_TARGET.reference, replaces };
}
