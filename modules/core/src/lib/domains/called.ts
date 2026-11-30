import * as z from "zod";
import { IndividualAddressSchema } from "./typed-links.js";

/** Who ran a call of a turn: the turn's model, or the reader, who ran a step the turn was refused under the page's own key. */
export const CALLED_BY = { model: "model", reader: "reader" } as const;

/** A call that a step made for its caller. It holds the called step's name, whether that step passed, the address of the call's
 *  record, and who ran it. */
export const CalledSchema = z.object({ name: z.string(), ok: z.boolean(), record: IndividualAddressSchema, by: z.enum([CALLED_BY.model, CALLED_BY.reader]) });
export type TCalled = z.infer<typeof CalledSchema>;
