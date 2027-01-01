/**
 * The domains a conversation stepper registers, apart from the contract a page reads, so a page bundle doesn't carry their
 * declarations.
 */
import * as z from "zod";
import { listOf } from "../../domains/lists.js";
import { IndividualAddressSchema } from "../../domains/references.js";
import type { TDomainDefinition } from "../../domains/resources.js";
import { CONVERSATION_DOMAIN } from "./conversation-names.js";
import { StatedGrantsSchema, StatedStepsSchema, SessionListSchema, SessionReadSchema, TurnAgentSchema } from "./conversation.js";
import { declareDomain } from "../../domains/declared-at.js";
import { conversationRecordDefinition } from "./conversation-record.js";

/** A model's response: the whole text, which a streaming caller also receives as a sequence of chunks. */
const ResponseSchema = z.object({ text: z.string().describe("The whole text the model produced.") });

/** The record a file a person adds to a question is kept as, which the stepper that keeps files registers. */
export const questionFileDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [CONVERSATION_DOMAIN.FILE],
	schema: IndividualAddressSchema,
	description: "The record a file a person adds to a question is kept as",
});

/** The domains a conversation stepper registers beside its question, whose schema the stepper states, since it reads the
 *  question from the line that sends the turn. */
export const conversationDomainDefinitions: TDomainDefinition[] = [
	declareDomain({ selectors: [CONVERSATION_DOMAIN.RESPONSE], schema: ResponseSchema, description: "A model's response" }),
	declareDomain({
		selectors: [CONVERSATION_DOMAIN.SESSION],
		schema: SessionReadSchema,
		list: listOf(SessionReadSchema, "turns", { time: "generatedAtTime" }),
		description: "The turns of a conversation's session",
	}),
	declareDomain({
		selectors: [CONVERSATION_DOMAIN.SESSIONS],
		schema: SessionListSchema,
		list: listOf(SessionListSchema, "sessions", { time: "generatedAtTime" }),
		description: "The sessions of conversations a store holds",
	}),
	declareDomain({
		selectors: [CONVERSATION_DOMAIN.AGENT],
		schema: TurnAgentSchema,
		description: "An agent that a question may name, with the principal that a grant to it names, what a turn takes beyond its read, and the caller's grants to it",
	}),
	declareDomain({
		selectors: [CONVERSATION_DOMAIN.GRANTS],
		schema: StatedGrantsSchema,
		description: "A delegation that the asker signed to an agent for what they allow it, or a list of them",
	}),
	declareDomain({
		selectors: [CONVERSATION_DOMAIN.STEPS],
		schema: StatedStepsSchema,
		description: 'The methods of one or more steps, as a JSON array, as in ["GraphStepper-createTyped"]',
	}),
	questionFileDomainDefinition,
	conversationRecordDefinition,
];
