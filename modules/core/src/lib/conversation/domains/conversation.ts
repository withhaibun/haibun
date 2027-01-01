/**
 * conversation: the schemas of the contract of a conversation with a model, beside taiwa's. A conversation stepper declares
 * its steps with the domains `conversation-names.ts` names, so a client finds each step by what it takes and returns rather
 * than by the stepper's method names: the step that takes a question and returns a response sends a turn, and the steps that
 * return a session, the sessions, a turn's key and a question's file read and keep them. Each record of a stepper's models
 * offers a client what `ConversationModelSchema` reads.
 */
import * as z from "zod";
import { CountedFields } from "../../domains/hypermedia.js";
import { ChatStatusSchema } from "./turn-status.js";
import { aType, ContextQuerySchema, type TContextPattern } from "./context-patterns.js";
import { fromJsonText, parseJsonText } from "../../domains/json-text.js";
import { productData } from "../../domains/protocol.js";
import { StepMethodSchema } from "../../steps/domains/step-method.js";
import { AccessQuery, type AccessQueryLevel, type TDomainDefinition, VisibilitySchema, visibilityOf } from "../../domains/resources.js";
import { CONVERSATION_DOMAIN } from "./conversation-names.js";
import { CalledSchema } from "../../domains/called.js";
import { declareDomain } from "../../domains/declared-at.js";

/** A model as an ask lists it: what the endpoint reports it can do, and whether it is the standing default. A model's record
 *  holds more, which an ask doesn't read. */
export const ConversationModelSchema = z.looseObject({
	id: z.string(),
	displayName: z.string().optional(),
	capabilities: z.looseObject({ tools: z.boolean().optional(), thinking: z.boolean().optional() }).optional(),
	/** Whether this is the standing default, the model that receives a call outside any turn. */
	standing: z.boolean().optional(),
	/** The tokens the model's window holds, where its provider or its profile states them. */
	contextSize: z.number().int().positive().optional(),
});
export type TConversationModel = z.infer<typeof ConversationModelSchema>;

/** A provider that groups a model type's records, as discovery recorded it: whether it responded, how many models it
 *  listed, why it didn't respond, the host its requests are sent to, and the records that host is sent. */
export const ConversationProviderSchema = z.looseObject({
	id: z.string(),
	answered: z.boolean(),
	models: z.number(),
	why: z.string().optional(),
	host: z.string().optional(),
	receives: VisibilitySchema.optional(),
});
export type TConversationProvider = z.infer<typeof ConversationProviderSchema>;

/**
 * A turn of a session as the store reads it back. A turn is named by its question's record, which is what a page reads
 * actuality recorded, so a page addresses a turn, the turn it replies to and its session without a stepper's own names.
 */
const SessionTurnSchema = z
	.object({
		prompt: z.string().describe("What the reader asked."),
		response: z.string().describe("The model's response; empty before the model responded."),
		/** The lines the turn stated about the context it sent its model, as its response records them; empty before the turn wrote a response. */
		context: z.array(z.string()).describe("The lines the turn stated about the context it sent its model."),
		askId: z.string().describe("The question's record, which names the turn."),
		sayId: z.string().optional().describe("The response's record, once there is one."),
		inReplyTo: z.string().optional().describe("The question record of the turn this one replies to; unset for a session's first turn."),
		bundle: ContextQuerySchema.describe("The records the question referenced, which a page makes active again when a reader selects the turn."),
		generatedAtTime: z.string().describe("When the question was sent. This orders the turns, and a view shows the turns sent at or before the place its reader holds."),
		status: ChatStatusSchema.describe(
			"How the turn stands: running, completed, failed, stopped by its reader, or unverified, which is a turn that stated a handle its records don't hold.",
		),
		unverified: z.array(z.string()).optional().describe("The handles an unverified turn's response states that its records don't hold."),
		error: z.string().optional().describe("What the step failed with, where it failed."),
		calls: z
			.array(CalledSchema)
			.describe("The requests the turn sent its model's endpoint and the calls its model made, that ended, oldest first, each with whether it completed and its record."),
	})
	.strict();
export type TSessionTurn = z.infer<typeof SessionTurnSchema>;
/** A session's turns as the store reads them back, in the order they were sent, so the last is the latest. A step's
 *  products carry the step that produced them beside what the step declares, so the read is not strict; each turn is. */
export const SessionReadSchema = z.object({ turns: z.array(SessionTurnSchema), ...CountedFields });
/** The sessions the store holds, each named by its Conversation, newest first, with the count of sessions to
 *  the ceiling. */
export const SessionListSchema = z.object({
	...CountedFields,
	sessions: z.array(
		z
			.object({
				session: z.string().describe("The Conversation that the session's records are in."),
				label: z.string().describe("The conversation's name: the words of its first question, shortened."),
				generatedAtTime: z.string().describe("When its newest turn was sent. A page lists the sessions by this, most recent first."),
				turns: z.number().int().nonnegative().describe("How many turns the session holds. A page compares this with the count it read when the reader last opened the session."),
			})
			.strict(),
	),
});
export type TSessionList = z.infer<typeof SessionListSchema>;

/** The refusal of a reply that names no session, which says to set the session whenever inReplyTo is set. */
export const REPLY_WITHOUT_SESSION = "a reply must name its session: set session whenever inReplyTo is set";

/** The rounds of tool calls that a turn makes where its asker states no count, and the most an asker may state. A turn looks steps up, reads what a request needs and acts on it, so it takes several. */
export const TURN_ROUNDS = { usual: 10, most: 99 } as const;

/** What a turn sends beside its words: the patterns of the records it is about, the page's view, how many calls its model
 *  may chain, the session, named by its Conversation, and the turn it replies to, named by its question. Strict, so a
 *  key a sender renamed is refused rather than dropped. */
export const TurnEnvelopeSchema = z
	.object({
		patterns: ContextQuerySchema,
		viewLd: z.array(z.record(z.string(), z.unknown())),
		/** The tool calls the turn may chain, within the most the server that runs it allows. */
		maxToolCalls: z.number().int().min(0).optional(),
		/** The most tokens of the model's window that a request of the turn and its response use, where the asker holds the turn to fewer than the window. */
		contextLimit: z.number().int().positive().optional(),
		/** The level the records sent with the turn are read at, at most. The turn reads them at the narrower of it and the level of its call, so it narrows and doesn't widen. */
		readingAt: VisibilitySchema.optional(),
		session: z.string().min(1).optional().describe("Session"),
		inReplyTo: z.string().optional(),
	})
	.strict()
	.refine((envelope) => envelope.inReplyTo === undefined || envelope.session !== undefined, { message: REPLY_WITHOUT_SESSION, path: ["session"] });
export type TTurnEnvelope = z.input<typeof TurnEnvelopeSchema>;

/** Returns the field of a question that states the level its sender reads at. Every level states none, so the question's records are read at the level of its call. */
export const questionReadingAt = (level: AccessQueryLevel): Pick<TTurnEnvelope, "readingAt"> => (level === AccessQuery.all ? {} : { readingAt: visibilityOf(level) });

/** Record types named in a context argument, as the patterns that resolve to their members. */
const labelPatterns = (context: string): TContextPattern[] =>
	context
		.split(",")
		.map((label) => label.trim())
		.filter((label) => label.length > 0)
		.map((label) => aType(label));

/**
 * The three forms a context argument takes: the JSON envelope a client sends, the record types a feature line names,
 * and empty. A feature line writes an empty argument as the JSON string `""`, so it arrives quoted and states an empty
 * context. A quoted argument can't hold double quotes, so a feature line can't write the envelope as JSON: it names the
 * record types of its question, comma separated (`context "TestRun,Principal"`), which resolve to their members.
 */
function chatContext(context: string, ctx: z.RefinementCtx): unknown {
	const text = context.trim();
	// A feature line's question comes without a page, so its context states an empty view.
	if (text === "") return { patterns: [], viewLd: [] };
	if (text.startsWith("{")) return parseJsonText(text, ctx);
	const named = text.startsWith('"') ? parseJsonText(text, ctx) : text;
	return named === z.NEVER ? named : { patterns: labelPatterns(String(named)), viewLd: [] };
}

/** The statement of the keys an envelope sent that actuality doesn't read, which precedes the fix for a page built for another version. */
export const unreadKeysSaid = (keys: string): string => `the page sent ${keys}, which actuality does not read`;

/** What fixes an envelope a page built for another version of actuality sent, which reads keys this version doesn't. */
export const STALE_PAGE_FIX = "a page loaded before actuality was updated sends what it no longer reads, and reloading the page loads the one it serves";

/** Why an envelope was refused, in a sentence. A key the envelope doesn't declare is what a page built for another
 *  version of actuality sends, so that refusal names the keys and what fixes them. */
function envelopeRefusal(error: z.ZodError): string {
	const unread = error.issues.flatMap((issue) => (issue.code === "unrecognized_keys" ? issue.keys : []));
	const stated = z.prettifyError(error);
	if (unread.length === 0) return `the question's context was refused: ${stated}`;
	return `${unreadKeysSaid(unread.join(", "))}: ${STALE_PAGE_FIX}. ${stated}`;
}

/** The context a turn takes: the envelope a page sends, the record types a feature line writes, or an empty context. An
 *  envelope already read is read as it is. `envelopeRefusal` states why an envelope is refused. */
export const TurnContextSchema = z.preprocess((value, ctx) => {
	const given = typeof value === "string" ? chatContext(value, ctx) : value;
	if (given === z.NEVER) return given;
	const parsed = TurnEnvelopeSchema.safeParse(given);
	if (parsed.success) return parsed.data;
	ctx.addIssue({ code: "custom", message: envelopeRefusal(parsed.error), input: value });
	return z.NEVER;
}, TurnEnvelopeSchema);
export type TTurnContext = z.output<typeof TurnEnvelopeSchema>;

/** The context a turn takes, which each conversation's stepper declares as this one definition, so the first a deployment registers is
 *  the one each reads. */
export const questionDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [CONVERSATION_DOMAIN.QUESTION],
	schema: TurnContextSchema,
	description: "The context a turn takes: the envelope a page sends as JSON, the record types a feature line names, or an empty context",
});
declare module "../../domains/domains.js" {
	interface DomainTypes {
		[CONVERSATION_DOMAIN.QUESTION]: z.output<typeof TurnContextSchema>;
		[CONVERSATION_DOMAIN.GRANTS]: z.output<typeof GrantsSchema>;
		[CONVERSATION_DOMAIN.STEPS]: z.output<typeof StepMethodsSchema>;
	}
	interface DomainInputTypes {
		[CONVERSATION_DOMAIN.QUESTION]: z.input<typeof TurnEnvelopeSchema>;
		[CONVERSATION_DOMAIN.GRANTS]: z.input<typeof GrantsSchema>;
		[CONVERSATION_DOMAIN.STEPS]: z.input<typeof StepMethodsSchema>;
	}
}

/** The delegations that an asker signed to an agent, as documents. */
export const GrantsSchema = z.array(z.record(z.string(), z.unknown()));
/** The grants a line states: a list of signed documents, or the one that a step returned, without what dispatch adds to a step's products, which its signature doesn't cover. */
export const StatedGrantsSchema = fromJsonText(z.union([GrantsSchema.min(1), GrantsSchema.element.transform((grant) => [productData(grant)])]));

/** Steps by their methods, at least one. */
export const StepMethodsSchema = z.array(StepMethodSchema).min(1);
/** The steps a line states: a JSON array of their methods. */
export const StatedStepsSchema = fromJsonText(StepMethodsSchema);

/** An agent that a question may name: its id, the principal that a grant to it names as its controller, the actions a turn takes beyond its read, and the grants to it in force that the caller's own key signed. */
export const TurnAgentSchema = z.object({ agent: z.string(), controller: z.string(), actions: z.array(z.string()), grants: GrantsSchema });
export type TTurnAgent = z.infer<typeof TurnAgentSchema>;
