/**
 * The update of the features' records from the shape they had while a trace stated no types. A feature whose trace doesn't state the types it read and wrote is read as one that ran without a trace, so a
 * run given --once runs it again.
 */
import { SEQ_PATH_FIELD, SeqPathSchema, seqPathDomainDefinition } from "../../actuality/domains/seq-path.js";
import { isPersisted } from "../../domains/domain-topology.js";
import type { TRecordUpdate, TStoredDeclaration } from "../domains/record-updates.js";

const { topology } = seqPathDomainDefinition;
if (!isPersisted(topology)) throw new Error("the steps are records of a store, and their type declares no topology that one holds");
const { [SEQ_PATH_FIELD.reachedTypes]: _types, ...properties } = topology.properties;

// C-DECISION: the other fields of a step are those the type declares now, so the shape is read from it. A change of them states the shape before that change here, which the test of this update's digest asks for.
/** The declaration of a step whose record states no types that a feature reached, from which an earlier update takes its own. */
export const STEP_WITHOUT_TYPES = { topology: { ...topology, properties }, schema: SeqPathSchema.omit({ [SEQ_PATH_FIELD.reachedTypes]: true }) } satisfies TStoredDeclaration;

export const updates: readonly TRecordUpdate[] = [
	{
		outcome: "A feature that ran before its trace stated the types it read and wrote runs again",
		from: STEP_WITHOUT_TYPES,
		next: ({ [SEQ_PATH_FIELD.generatedKeys]: _generated, ...record }) => record,
	},
];
