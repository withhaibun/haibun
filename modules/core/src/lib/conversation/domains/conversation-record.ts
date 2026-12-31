/**
 * The Conversation type: the collection that each question, each response and each record a turn creates under a delegation over it states as the one it is in (`as:context`). A delegation whose
 * target is a conversation's address covers those members (`TReadBound`). A page makes the id of a conversation it opens, so it can sign that delegation before the first question.
 */
import * as z from "zod";
import { ACCESS_BROADEST_FIRST } from "../../domains/access-levels.js";
import { declareDomain } from "../../domains/declared-at.js";
import type { TDomainDefinition } from "../../domains/domain-definition.js";
import type { TTypeLevels } from "../../domains/domain-topology.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { MADE_HERE } from "../../domains/record-identity.js";
import { CONVERSATION_LABEL, CONVERSATION_RECORD_DOMAIN } from "../../domains/record-labels.js";
import { PersistedVertexSchema } from "../../domains/resource-identity.js";
import { AS_COLLECTION, PROV_ENTITY } from "../../domains/vocabularies.js";

export const ConversationRecordSchema = PersistedVertexSchema.extend({
	id: z.string().min(1),
	name: z.string().optional().describe("The words of the conversation's first question, shortened."),
	generatedAtTime: z.string(),
});

/** The levels of a conversation: any level, which its writer states. */
export const CONVERSATION_LEVELS: TTypeLevels = { type: CONVERSATION_LABEL, levels: ACCESS_BROADEST_FIRST };

export const conversationRecordDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "conversation", plural: "conversations" },
	selectors: [CONVERSATION_RECORD_DOMAIN],
	schema: ConversationRecordSchema,
	description: "A conversation: the collection of its questions, its responses and the records its turns create.",
	topology: {
		persistedAs: CONVERSATION_LABEL,
		type: AS_COLLECTION,
		subClassOf: [PROV_ENTITY],
		identity: MADE_HERE,
		id: "id",
		accessLevel: CONVERSATION_LEVELS.levels,
		properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
	},
});
