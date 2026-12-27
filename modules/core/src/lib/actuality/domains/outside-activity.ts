/**
 * What a document states that another instance did: one step, scenario, feature or actuality of its own. Nothing in a document proves that this instance recorded it, an export of
 * this instance's own store included, so it is a type of its own, and `SeqPath` holds what this instance did alone. Its record holds no digest, condition or verdict, so no
 * reader finds evidence in it.
 *
 * The record is identified by the document's version and the name the document gives the activity, so a name that two documents state is two records, and a document that is read
 * again names the ones it named.
 */
import * as z from "zod";
import { RECORDED_STATUS } from "../../domains/protocol.js";
import { PROV_ACTIVITY } from "../../domains/vocabularies.js";
import { OUTSIDE_ACTIVITY_LABEL, SOURCE_VERSION_LABEL } from "../../domains/record-labels.js";
import { ACCESS_BROADEST_FIRST, LinkRelations, PersistedVertexSchema, PRINCIPAL_LABEL, type TDomainDefinition } from "../../domains/resources.js";
import { MAKER } from "../../domains/domain-topology.js";
import type { TRecordIdentity } from "../../domains/record-identity.js";
import { declareDomain } from "../../domains/declared-at.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "./seq-path.js";

/** The properties of an activity that a document states, each named as the property of a step's record it is read from, apart from `name`, the id the document gives the activity. */
export const OUTSIDE_ACTIVITY_FIELD = {
	id: SEQ_PATH_FIELD.id,
	name: "name",
	stepText: SEQ_PATH_FIELD.stepText,
	called: SEQ_PATH_FIELD.called,
	actionStatus: SEQ_PATH_FIELD.actionStatus,
	error: SEQ_PATH_FIELD.error,
	generatedAtTime: SEQ_PATH_FIELD.generatedAtTime,
	endedAtTime: SEQ_PATH_FIELD.endedAtTime,
} as const;

export const OUTSIDE_ACTIVITY_EDGE = { wasDerivedFrom: LinkRelations.WAS_DERIVED_FROM.rel, isPartOf: SEQ_PATH_EDGE.isPartOf, performedBy: SEQ_PATH_EDGE.performedBy } as const;

/** What identifies an activity a document states: the name the document gives it, by the version of the document. */
// C-DECISION: a store that held such an activity as a step, from before it kept the version of the document, has nothing to name it by, so the update that gives it this type keeps the id it had.
export const OUTSIDE_ACTIVITY_IDENTITY: TRecordIdentity = [{ named: OUTSIDE_ACTIVITY_FIELD.name, by: [OUTSIDE_ACTIVITY_EDGE.wasDerivedFrom] }, { made: true }];

export const OutsideActivitySchema = PersistedVertexSchema.extend({
	[OUTSIDE_ACTIVITY_FIELD.id]: z.string().min(1),
	[OUTSIDE_ACTIVITY_FIELD.name]: z.string().min(1),
	[OUTSIDE_ACTIVITY_FIELD.stepText]: z.string(),
	[OUTSIDE_ACTIVITY_FIELD.called]: z.string().optional(),
	[OUTSIDE_ACTIVITY_FIELD.actionStatus]: z.enum(RECORDED_STATUS),
	[OUTSIDE_ACTIVITY_FIELD.error]: z.string().optional(),
	[OUTSIDE_ACTIVITY_FIELD.generatedAtTime]: z.string(),
	[OUTSIDE_ACTIVITY_FIELD.endedAtTime]: z.string().optional(),
});

export const outsideActivityDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "activity of another instance", plural: "activities of other instances" },
	selectors: ["outside-activity"],
	schema: OutsideActivitySchema,
	description:
		"What an imported document states that another instance did, by the name the document gives it. This instance didn't verify it, and reads it as no evidence of what ran here.",
	topology: {
		persistedAs: OUTSIDE_ACTIVITY_LABEL,
		accessLevel: ACCESS_BROADEST_FIRST,
		subClassOf: PROV_ACTIVITY,
		id: OUTSIDE_ACTIVITY_FIELD.id,
		identity: OUTSIDE_ACTIVITY_IDENTITY,
		displayLabel: OUTSIDE_ACTIVITY_FIELD.stepText,
		writtenByEngine: true,
		properties: {
			[OUTSIDE_ACTIVITY_FIELD.id]: LinkRelations.IDENTIFIER.rel,
			[OUTSIDE_ACTIVITY_FIELD.name]: LinkRelations.NAME.rel,
			[OUTSIDE_ACTIVITY_FIELD.stepText]: LinkRelations.CONTENT.rel,
			[OUTSIDE_ACTIVITY_FIELD.called]: LinkRelations.CALLED.rel,
			[OUTSIDE_ACTIVITY_FIELD.actionStatus]: LinkRelations.ACTION_STATUS.rel,
			[OUTSIDE_ACTIVITY_FIELD.error]: LinkRelations.CONTENT.rel,
			[OUTSIDE_ACTIVITY_FIELD.generatedAtTime]: LinkRelations.GENERATED_AT_TIME.rel,
			[OUTSIDE_ACTIVITY_FIELD.endedAtTime]: LinkRelations.ENDED_AT_TIME.rel,
		},
		// A document can name an activity, and whoever performed it, without stating a record of either.
		edges: {
			[OUTSIDE_ACTIVITY_EDGE.wasDerivedFrom]: { rel: LinkRelations.WAS_DERIVED_FROM.rel, range: SOURCE_VERSION_LABEL, reference: true, functional: true },
			[OUTSIDE_ACTIVITY_EDGE.isPartOf]: { rel: LinkRelations.PART_OF.rel, range: OUTSIDE_ACTIVITY_LABEL, reference: true, functional: true },
			[OUTSIDE_ACTIVITY_EDGE.performedBy]: { rel: LinkRelations.PERFORMED_BY.rel, range: PRINCIPAL_LABEL, reference: true, functional: true, maker: MAKER.source },
		},
		sortColumns: { [OUTSIDE_ACTIVITY_FIELD.generatedAtTime]: "TIMESTAMPTZ" },
	},
});
