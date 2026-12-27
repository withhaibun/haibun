/**
 * The update of the activities that a document or another instance stated, which a store held as steps (`SeqPath`). Each links the step here that brought it, as every record a step writes does,
 * and no step this instance recorded links one.
 */
import { OUTSIDE_ACTIVITY_EDGE } from "../../actuality/domains/outside-activity.js";
import { outsideActivityFields } from "../../actuality/derivations/outside-activities.js";
import { seqPathDomainDefinition } from "../../actuality/domains/seq-path.js";
import type { THypermediaTopology } from "../../domains/domain-topology.js";
import { LinkRelations, PROVENANCE_RELS } from "../../domains/link-relations.js";
import { OUTSIDE_ACTIVITY_LABEL, PRINCIPAL_LABEL } from "../../domains/record-labels.js";
import type { TRecordUpdate, TStoredDeclaration } from "../domains/record-updates.js";
import { NODE_KEY, referencedIds, referenceTo, type TNode } from "../domains/unit.js";

const { schema, topology } = seqPathDomainDefinition;
// C-DECISION: the fields of a step are those the type declares now, so the shape is read from it. A change of them states the shape before that change here, which the test of this update's digest asks for.
/** The shape of a step where a store held those of other instances too, so its id didn't state that this instance alone recorded it. */
const EARLIER_STEP: TStoredDeclaration = { schema, topology: { ...(topology as THypermediaTopology), observesActuality: undefined, writtenByEngine: true } };

const { isPartOf, performedBy } = OUTSIDE_ACTIVITY_EDGE;

/** Returns a step as it is, or an activity another instance recorded as an `OutsideActivity` under the id it had, with what brought it here. */
function next(record: TNode): TNode {
	if (referencedIds(record[LinkRelations.WAS_GENERATED_BY.rel]).length === 0) return record;
	const id = String(record.id);
	const linked = [[performedBy, PRINCIPAL_LABEL] as const, [isPartOf, OUTSIDE_ACTIVITY_LABEL] as const].flatMap(([rel, label]) =>
		referencedIds(record[rel]).map((name) => [rel, referenceTo(label, name)] as const),
	);
	const provenance = Object.entries(record).filter(([key]) => PROVENANCE_RELS.has(key));
	return { ...Object.fromEntries([...provenance, ...linked]), ...outsideActivityFields(record, id), id, [NODE_KEY.type]: OUTSIDE_ACTIVITY_LABEL, accessLevel: record.accessLevel };
}

export const updates: readonly TRecordUpdate[] = [
	{
		outcome: "An activity that a document or another instance stated is held apart from the steps this instance recorded",
		from: EARLIER_STEP,
		retypes: OUTSIDE_ACTIVITY_LABEL,
		next,
	},
];
