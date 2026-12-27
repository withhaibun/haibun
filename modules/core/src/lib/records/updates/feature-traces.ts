/**
 * The update of the features' records from the shape they had while a trace stated the keys a feature wrote and not what it wrote. A feature whose trace doesn't state what it wrote is read as one that
 * ran without a trace, so a run given --once runs it again.
 */
import * as z from "zod";
import { SEQ_PATH_FIELD, SeqPathSchema, seqPathDomainDefinition } from "../../actuality/domains/seq-path.js";
import { isPersisted } from "../../domains/domain-topology.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { hbnTerm } from "../../domains/vocabularies.js";
import type { TRecordUpdate, TStoredDeclaration } from "../domains/record-updates.js";

const { generatedKeys } = SEQ_PATH_FIELD;
const RECORDS_WHOLE = "recordsWhole";
const { topology } = seqPathDomainDefinition;
if (!isPersisted(topology)) throw new Error("the steps are records of a store, and their type declares no topology that one holds");

// C-DECISION: the other fields of a step are those the type declares now, so the shape is read from it. A change of them states the shape before that change here, which the test of this update's digest asks for.
const properties: typeof topology.properties = { ...topology.properties, [RECORDS_WHOLE]: { rel: LinkRelations.TAG.rel, iri: hbnTerm(RECORDS_WHOLE) } };
/** The shape of a step where a feature's record listed the keys it wrote, and whether its trace held them whole. */
export const TRACED_STEP = {
	schema: SeqPathSchema.extend({ [generatedKeys]: z.array(z.string()).optional(), [RECORDS_WHOLE]: z.boolean().optional() }),
	topology: { ...topology, properties },
} satisfies TStoredDeclaration;

export const updates: readonly TRecordUpdate[] = [
	{
		outcome: "A feature that ran before its trace stated what it wrote runs again",
		from: TRACED_STEP,
		next: ({ [generatedKeys]: _keys, [RECORDS_WHOLE]: _whole, ...record }) => record,
	},
];
