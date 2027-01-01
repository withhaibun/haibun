/** The updates of the records that wait in a queue, from the shape they had before the refusal of a caller that lacks an action could name the step that requires it. */
import * as z from "zod";
import { LacksActionCauseSchema, RefusalCauseSchema } from "../../domains/refusal.js";
import { INVALIDATION_DOMAINS } from "../domains/invalidation.js";
import type { TRecordUpdate, TStoredDeclaration } from "../domains/record-updates.js";

/** The causes the shape before this one held, from which an earlier update takes its own. */
export const UNNAMED_STEP_CAUSES = [LacksActionCauseSchema.omit({ step: true }), ...RefusalCauseSchema.options.slice(1)] as const;
/** A refusal's cause that names no step. */
export const UnnamedStepSchema = z.discriminatedUnion("cause", UNNAMED_STEP_CAUSES);

/** Returns the update of a type that waits in a queue, as `queuedCauseUpdate` does. Each record is kept as it is, since a refusal may leave the step out. */
export const refusedStepUpdate = (
	topology: TStoredDeclaration["topology"],
	queued: z.ZodObject,
	declared: (schema: z.ZodObject) => z.ZodType = (schema) => schema,
): TRecordUpdate => ({
	outcome: "A queued record's refusal for lack of an action can name the step that requires it",
	from: { topology, schema: declared(queued.safeExtend({ refused: UnnamedStepSchema.optional() })) },
	next: (record) => record,
});

export const updates = INVALIDATION_DOMAINS.map(({ topology, schema }) => refusedStepUpdate(topology, z.instanceof(z.ZodObject).parse(schema)));
