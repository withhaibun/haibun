/**
 * A LogMessage individual holds one message that actuality logged.
 *
 * A step writes itself as a SeqPath individual. Each message the step logs is written as a LogMessage that references
 * that step's SeqPath through `isPartOf`. One query over LogMessage and SeqPath individuals returns actuality's record.
 * The query orders it by time and filters it by level. Actuality doesn't hold a second record that has to stay
 * consistent with this one.
 *
 * The topology declares the level with the context rel. A view offers each context field as a filter beside the type, so a
 * reader doesn't write a condition for the level.
 */
import { MADE_HERE } from "./record-identity.js";
import * as z from "zod";
import { HAIBUN_LOG_LEVELS } from "./protocol.js";
import { ACTUALITY_FIELD, RECORDED_AT_TIME_FIELD } from "../actuality/domains/seq-path.js";
import { Access, LinkRelations, PersistedVertexSchema, SEQ_PATH_LABEL, type TDomainDefinition } from "./resources.js";
import { PROV_ENTITY } from "./vocabularies.js";
import { declareDomain } from "./declared-at.js";

const LOG_MESSAGE_DOMAIN = "log-message";
export const LOG_MESSAGE_LABEL = "LogMessage";

/** LogMessage field names. The schema, the topology and each writer of a LogMessage read them. */
export const LOG_MESSAGE_FIELD = {
	id: "id",
	message: "message",
	level: "level",
	generatedAtTime: "generatedAtTime",
	/** The actuality feature that logged this message. */
	actuality: ACTUALITY_FIELD,
	/** When this record was written. */
	recordedAtTime: RECORDED_AT_TIME_FIELD,
} as const;

/** LogMessage edge names. */
export const LOG_MESSAGE_EDGE = {
	/** The SeqPath of the step that logged this message. */
	isPartOf: "isPartOf",
} as const;

// Non-strict for the same reason as SeqPathSchema. `isPartOf` is an edge field: its writer states the id of the step's record, and a store writes the
// edge to that record beside it. A message of a step whose record isn't written, such as a read's, reaches a record the store doesn't hold.
export const LogMessageSchema = PersistedVertexSchema.extend({
	[LOG_MESSAGE_FIELD.id]: z.string(),
	[LOG_MESSAGE_FIELD.message]: z.string(),
	[LOG_MESSAGE_FIELD.level]: z.enum(HAIBUN_LOG_LEVELS),
	[LOG_MESSAGE_FIELD.generatedAtTime]: z.string(),
	[LOG_MESSAGE_FIELD.actuality]: z.string(),
	[LOG_MESSAGE_FIELD.recordedAtTime]: z.string(),
	[LOG_MESSAGE_EDGE.isPartOf]: z.string().optional(),
});
export const logMessageDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "log message", plural: "log messages" },
	selectors: [LOG_MESSAGE_DOMAIN],
	schema: LogMessageSchema,
	description: "A message that actuality logged while a step ran. It holds the message text, its level and the time it was generated. It references the step that logged it.",
	topology: {
		persistedAs: LOG_MESSAGE_LABEL,
		identity: MADE_HERE,
		accessLevel: Access.confidential,
		subClassOf: PROV_ENTITY,
		id: LOG_MESSAGE_FIELD.id,
		instrumentation: true,
		observesActuality: true,
		countedBy: [LOG_MESSAGE_FIELD.level, ACTUALITY_FIELD],
		// A reader receives a logged message as a log event. This record is the durable copy of that event, so announcing
		// the write would report the message a second time, once per field.
		announceWrites: false,
		properties: {
			[LOG_MESSAGE_FIELD.id]: LinkRelations.IDENTIFIER.rel,
			[LOG_MESSAGE_FIELD.message]: LinkRelations.CONTENT.rel,
			[LOG_MESSAGE_FIELD.level]: LinkRelations.CONTEXT.rel,
			[LOG_MESSAGE_FIELD.actuality]: LinkRelations.CONTEXT.rel,
			[LOG_MESSAGE_FIELD.generatedAtTime]: LinkRelations.GENERATED_AT_TIME.rel,
			[LOG_MESSAGE_FIELD.recordedAtTime]: LinkRelations.RECORDED_AT_TIME.rel,
		},
		edges: { [LOG_MESSAGE_EDGE.isPartOf]: { rel: LinkRelations.PART_OF.rel, range: SEQ_PATH_LABEL, reference: true, functional: true } },
		sortColumns: { [LOG_MESSAGE_FIELD.recordedAtTime]: "TIMESTAMPTZ", [LOG_MESSAGE_FIELD.actuality]: "TEXT" },
	},
});
