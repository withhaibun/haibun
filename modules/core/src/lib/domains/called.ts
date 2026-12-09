import * as z from "zod";
import { IndividualAddressSchema } from "./typed-links.js";

/** A call that a step made for its caller. It holds the called step's name, whether that step passed, the address of the call's
 *  record, and the address of the agent that performed it, which the view links: a turn's model, or the reader's key that ran a step
 *  the turn was refused. */
export const CalledSchema = z.object({ name: z.string(), ok: z.boolean(), record: IndividualAddressSchema, performer: IndividualAddressSchema });
export type TCalled = z.infer<typeof CalledSchema>;
