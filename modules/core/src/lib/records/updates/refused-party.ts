/** The updates of the records that wait in a queue, from the shape they had before the refusal of a party that a call doesn't act for stated the delegation the call lacks. */
import * as z from "zod";
import { RefusalCauseSchema, UnheldCauseSchema } from "../../domains/refusal.js";
import { INVALIDATION_DOMAINS } from "../domains/invalidation.js";
import type { TRecordUpdate, TStoredDeclaration } from "../domains/record-updates.js";

const [first, ...rest] = RefusalCauseSchema.options;
/** A refusal's cause without the delegation. */
const EarlierCauseSchema = z.discriminatedUnion("cause", [first, ...rest.map((option) => (option === UnheldCauseSchema ? UnheldCauseSchema.omit({ acting: true }) : option))]);

/** Returns the update of a type that waits in a queue: its topology, its schema, which spreads `QueuedFields`, and the form its declaration gives that schema. The delegation is optional, so each
 *  record is kept as it is. */
export const refusedPartyUpdate = (
	topology: TStoredDeclaration["topology"],
	queued: z.ZodObject,
	declared: (schema: z.ZodObject) => z.ZodType = (schema) => schema,
): TRecordUpdate => ({
	outcome: "A queued record's refusal states the delegation that a call for a party lacks",
	from: { topology, schema: declared(queued.safeExtend({ refused: EarlierCauseSchema.optional() })) },
	next: (record) => record,
});

export const updates = INVALIDATION_DOMAINS.map(({ topology, schema }) => refusedPartyUpdate(topology, z.instanceof(z.ZodObject).parse(schema)));
