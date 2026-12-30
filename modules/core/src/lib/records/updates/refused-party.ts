/** The updates of the records that wait in a queue, from the shape they had before the refusal of a party that a call doesn't act for stated the delegation the call lacks. */
import * as z from "zod";
import { UnheldCauseSchema } from "../../domains/refusal.js";
import { INVALIDATION_DOMAINS } from "../domains/invalidation.js";
import { queuedCauseUpdate } from "./limit-visibility.js";
import { NAMED_CORRECTION_CAUSES } from "./unread-correction.js";

const [first, ...rest] = NAMED_CORRECTION_CAUSES;
/** A refusal's cause without the delegation. */
const EarlierCauseSchema = z.discriminatedUnion("cause", [first, ...rest.map((option) => (option === UnheldCauseSchema ? UnheldCauseSchema.omit({ acting: true }) : option))]);

export const refusedPartyUpdate = queuedCauseUpdate("A queued record's refusal states the delegation that a call for a party lacks", EarlierCauseSchema);

export const updates = INVALIDATION_DOMAINS.map(({ topology, schema }) => refusedPartyUpdate(topology, z.instanceof(z.ZodObject).parse(schema)));
