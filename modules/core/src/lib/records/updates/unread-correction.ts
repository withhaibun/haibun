/** The updates of the records that wait in a queue, from the shape they had before the refusal of a corrected claim could leave out a correction that its caller doesn't read. */
import * as z from "zod";
import { CorrectedCauseSchema, RefusalCauseSchema } from "../../domains/refusal.js";
import { INVALIDATION_DOMAINS } from "../domains/invalidation.js";
import type { TRecordUpdate, TStoredDeclaration } from "../domains/record-updates.js";

/** A refusal's cause that always names the correction of a corrected claim. */
const NamedCorrectionSchema = z.discriminatedUnion("cause", [
	RefusalCauseSchema.options[0],
	...RefusalCauseSchema.options.slice(1).map((option) => (option === CorrectedCauseSchema ? CorrectedCauseSchema.required({ correction: true }) : option)),
]);

/** Returns the update of a type that waits in a queue, from its shape where a refusal's cause was `cause`: its topology, its schema, which spreads `QueuedFields`, and the form its declaration
 *  gives that schema. What the later cause states is optional, so each record is kept as it is. */
export const queuedCauseUpdate =
	(outcome: string, cause: z.ZodType) =>
	(topology: TStoredDeclaration["topology"], queued: z.ZodObject, declared: (schema: z.ZodObject) => z.ZodType = (schema) => schema): TRecordUpdate => ({
		outcome,
		from: { topology, schema: declared(queued.safeExtend({ refused: cause.optional() })) },
		next: (record) => record,
	});

export const unreadCorrectionUpdate = queuedCauseUpdate("A queued record's refusal of a corrected claim leaves out a correction its caller doesn't read", NamedCorrectionSchema);
/** The causes the shape before this one held, from which an earlier update takes its own. */
export const NAMED_CORRECTION_CAUSES = NamedCorrectionSchema.options;

export const updates = INVALIDATION_DOMAINS.map(({ topology, schema }) => unreadCorrectionUpdate(topology, z.instanceof(z.ZodObject).parse(schema)));
