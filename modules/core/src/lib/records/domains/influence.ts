/**
 * The part a model has in what an instance holds. The instance keeps one record for each model and each level that turns of the model read at, and a store links each record that a turn
 * writes to it through `prov:qualifiedInfluence` (`RecordChanges`). The link states that a model took part in the record, and which, for as long as the record is held: a later writer
 * doesn't replace it, and it doesn't name the turn's step, whose record retention removes.
 *
 * The record is read at the level its turns read at, so a reader who may not read that far doesn't learn which model took part, or at which level.
 */
import * as z from "zod";
import { declareDomain } from "../../domains/declared-at.js";
import { MAKER, PROPERTY_HOLDS } from "../../domains/domain-topology.js";
import { ACCESS_BROADEST_FIRST, INFLUENCE_LABEL, LinkRelations, PersistedVertexSchema, type TDomainDefinition } from "../../domains/resources.js";
import { PROV_AGENT_OF, PROV_INFLUENCE } from "../../domains/vocabularies.js";
import type { TRecordIdentity } from "../../domains/record-identity.js";

export const INFLUENCE_FIELD = { id: "id", agent: "agent", accessLevel: LinkRelations.ACCESS_LEVEL.rel, generatedAtTime: "generatedAtTime" } as const;

// C-DECISION: the level a model's turns read at is the level of the record itself, and no field beside it, so the two can't differ.
/** `agent` is the id a deployment gives the model. An influence that names none is one whose agent this instance doesn't know. */
export const InfluenceSchema = PersistedVertexSchema.extend({
	[INFLUENCE_FIELD.id]: z.string().min(1),
	[INFLUENCE_FIELD.agent]: z.string().min(1).optional(),
	[INFLUENCE_FIELD.generatedAtTime]: z.iso.datetime(),
});
export type TInfluence = z.infer<typeof InfluenceSchema>;

/** The keys an influence's id is derived from: what it states, so each store derives one id for one model and level. */
export const INFLUENCE_IDENTITY: TRecordIdentity = [{ key: [INFLUENCE_FIELD.agent, INFLUENCE_FIELD.accessLevel] }, { key: [INFLUENCE_FIELD.accessLevel] }];

export const influenceDomainDefinition: TDomainDefinition = declareDomain({
	selectors: ["influence"],
	schema: InfluenceSchema,
	description: "The part a model has in the records its turns wrote, at the level the turns read at.",
	topology: {
		persistedAs: INFLUENCE_LABEL,
		accessLevel: ACCESS_BROADEST_FIRST,
		type: PROV_INFLUENCE,
		id: INFLUENCE_FIELD.id,
		identity: INFLUENCE_IDENTITY,
		displayLabel: INFLUENCE_FIELD.agent,
		plumbing: true,
		observesActuality: true,
		writtenOnce: true,
		properties: {
			[INFLUENCE_FIELD.id]: LinkRelations.IDENTIFIER.rel,
			// The agent is the id a deployment gives its model, whose type haibun doesn't know, so no edge links it.
			[INFLUENCE_FIELD.agent]: { rel: LinkRelations.ATTRIBUTED_TO.rel, iri: PROV_AGENT_OF, holds: PROPERTY_HOLDS.unlinkedId, maker: MAKER.source },
			[INFLUENCE_FIELD.generatedAtTime]: LinkRelations.GENERATED_AT_TIME.rel,
		},
	},
});
