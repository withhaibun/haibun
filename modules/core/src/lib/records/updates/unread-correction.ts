/** The updates of the records that wait in a queue, from the shape they had before the refusal of a corrected claim could leave out a correction that its caller doesn't read. */
import * as z from "zod";
import { CorrectedCauseSchema } from "../../domains/refusal.js";
import { INVALIDATION_DOMAINS } from "../domains/invalidation.js";
import { LEVEL_LIMIT_CAUSES, queuedCauseUpdate } from "./limit-visibility.js";

const [first, ...rest] = LEVEL_LIMIT_CAUSES;
/** A refusal's cause that always names the correction of a corrected claim. */
const NamedCorrectionSchema = z.discriminatedUnion("cause", [
	first,
	...rest.map((option) => (option === CorrectedCauseSchema ? CorrectedCauseSchema.required({ correction: true }) : option)),
]);

export const unreadCorrectionUpdate = queuedCauseUpdate("A queued record's refusal of a corrected claim leaves out a correction its caller doesn't read", NamedCorrectionSchema);
/** The causes the shape before this one held, from which an earlier update takes its own. */
export const NAMED_CORRECTION_CAUSES = NamedCorrectionSchema.options;

export const updates = INVALIDATION_DOMAINS.map(({ topology, schema }) => unreadCorrectionUpdate(topology, z.instanceof(z.ZodObject).parse(schema)));
