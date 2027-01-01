/** The updates of the records that wait in a queue, from the shape they had before a remedy could call a failed step again, or state what a person does where no call does it. */
import * as z from "zod";
import { CallAgainSchema, InstructSchema, RemedySchema } from "../../transport/domains/rpc-wire.js";
import { INVALIDATION_DOMAINS } from "../domains/invalidation.js";
import { UnnamedStepSchema } from "./refused-step.js";
import type { TRecordUpdate, TStoredDeclaration } from "../domains/record-updates.js";

const [first, ...rest] = RemedySchema.options;
/** The remedies the shape before this one held, from which an earlier update takes its own. */
export const EarlierRemedySchema = z.discriminatedUnion("do", [first, ...rest.filter((option) => option !== CallAgainSchema && option !== InstructSchema)]);

/** Returns the update of a type that waits in a queue, as `queuedCauseUpdate` does. Each record is kept as it is, since every earlier remedy is a remedy now. */
export const statedRemediesUpdate = (
	topology: TStoredDeclaration["topology"],
	queued: z.ZodObject,
	declared: (schema: z.ZodObject) => z.ZodType = (schema) => schema,
): TRecordUpdate => ({
	outcome: "A queued record's remedy can call a failed step again, or state what a person does where no call does it",
	from: { topology, schema: declared(queued.safeExtend({ refused: UnnamedStepSchema.optional(), remedy: EarlierRemedySchema.optional() })) },
	next: (record) => record,
});

export const updates = INVALIDATION_DOMAINS.map(({ topology, schema }) => statedRemediesUpdate(topology, z.instanceof(z.ZodObject).parse(schema)));
