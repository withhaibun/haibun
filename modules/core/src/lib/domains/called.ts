import * as z from "zod";
import { ActionSchema } from "./actions.js";
import { IndividualAddressSchema } from "./references.js";

const TOKENS = z.number().int().nonnegative().optional();

/** A request that an activity sent another host: its method and its path, without the host or a query; the shape of its body as JSON, which
 *  states each posted text by its length alone; the most tokens it may use of the model's window; and the tokens of its prompt and of its
 *  response, as the host's reply states them. */
export const SentRequestSchema = z.object({ method: z.string(), path: z.string(), shape: z.string(), contextSize: TOKENS, promptTokens: TOKENS, responseTokens: TOKENS });
export type TSentRequest = z.infer<typeof SentRequestSchema>;

/** A sent request as a line: its method and its path. */
export const sentRequestSaid = ({ method, path }: Pick<TSentRequest, "method" | "path">): string => `${method} ${path}`;

/** What a step did for its caller: a call of a step, or a request it sent the endpoint of a turn's model, which `request` states. It holds
 *  the name of the called step or the request's line, whether it passed (unset while it runs), the address of its record, and the address of
 *  the agent that performed it, which the view links: a turn's model, or the reader's key that ran a step the turn was refused. */
export const CalledSchema = z.object({
	name: z.string(),
	ok: z.boolean().optional(),
	record: IndividualAddressSchema,
	performer: IndividualAddressSchema,
	request: SentRequestSchema.optional(),
	/** The action that nothing allowed the call, where it was refused for want of it. */
	lacks: ActionSchema.optional(),
	/** The delegation that the call ran under, where it ran under one. */
	grant: IndividualAddressSchema.optional(),
});
export type TCalled = z.infer<typeof CalledSchema>;

/** Why the person who asked can't allow a step to the agent: `lacks` states each action it requires that their own permissions don't include, and `unread` that it reads confidential records which the turn may not read. */
export const NotAllowableSchema = z.discriminatedUnion("because", [
	z.object({ because: z.literal("lacks"), actions: z.array(ActionSchema).min(1) }),
	z.object({ because: z.literal("unread") }),
]);
export type TNotAllowable = z.infer<typeof NotAllowableSchema>;
