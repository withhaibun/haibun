/**
 * Recallable tags (reactions-and-tags.md, design 1): a `Concept` (`skos:Concept`) names a tag, and a `Tagging` (an `oa:Annotation`
 * motivated by `oa:tagging`) tags a record, or a passage of one, with a concept. A tagging never changes the record it tags, so a tag
 * is authored, filtered and recalled on its own, and it isn't read more widely than the record it tags.
 */
import { namedByItself } from "./record-identity.js";
import * as z from "zod";
import { OA_ANNOTATION, OA_TAGGING, PROV_ENTITY, SKOS_CONCEPT } from "./vocabularies.js";
import { declareDomain } from "./declared-at.js";
import { ACCESS_BROADEST_FIRST } from "./access-levels.js";
import { PersistedVertexSchema, RESOURCE_LABEL } from "./resource-identity.js";
import { CONCEPT_DOMAIN, CONCEPT_LABEL, TAGGING_DOMAIN, TAGGING_LABEL } from "./record-labels.js";
import { LinkRelations } from "./link-relations.js";
import { MAKER, PROPERTY_HOLDS } from "./domain-topology.js";
import { INDEX_LAYOUT } from "./index-view.js";
import type { TDomainDefinition } from "./domain-definition.js";
import type { TRecordType } from "../steps/domains/quad-types.js";

/** A concept: its slug, which is its id, its preferred label, and the concept of another scheme it matches exactly, where one does. */
export const ConceptSchema = PersistedVertexSchema.extend({
	id: z.string().min(1).describe("The concept's slug, which its address names."),
	prefLabel: z.string().min(1).describe("The concept's preferred label."),
	exactMatch: z.string().optional().describe("The IRI of a concept of another scheme that this one matches exactly."),
	generatedAtTime: z.string(),
});
export type TConcept = z.infer<typeof ConceptSchema>;

/** What a concept's narrower concepts are to it, as its count and its pane name them. */
const CONCEPT_GROUPS = "Groups";

export const conceptDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "concept", plural: "concepts" },
	selectors: [CONCEPT_DOMAIN],
	schema: ConceptSchema,
	description: "A tag's concept: a preferred label that names it, a broader concept it narrows, and a concept of another scheme it matches.",
	topology: {
		persistedAs: CONCEPT_LABEL,
		identity: namedByItself("id"),
		type: SKOS_CONCEPT,
		id: "id",
		accessLevel: ACCESS_BROADEST_FIRST,
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			prefLabel: LinkRelations.PREF_LABEL.rel,
			exactMatch: { rel: LinkRelations.EXACT_MATCH.rel, holds: PROPERTY_HOLDS.address },
			generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
		},
		edges: { [LinkRelations.BROADER.rel]: { rel: LinkRelations.BROADER.rel, range: CONCEPT_LABEL, reference: true, functional: true, addsTo: true } },
		displayLabel: "prefLabel",
		// A concept is listed under its broader concept, so an index shows the hierarchy.
		incomingTallies: [{ id: "groups", fromLabel: CONCEPT_LABEL, edgeRel: LinkRelations.BROADER.rel, label: CONCEPT_GROUPS }],
		index: {
			defaultLayout: INDEX_LAYOUT.thread,
			threadEdges: [LinkRelations.BROADER.rel],
			linkedFrom: [{ type: CONCEPT_LABEL, edge: LinkRelations.BROADER.rel, title: CONCEPT_GROUPS }],
		},
	},
});

/** A tagging: why it was made, `oa:tagging`, when, and when a person recalled it where it was an agent's proposal. */
export const TaggingSchema = PersistedVertexSchema.extend({
	id: z.string(),
	motivatedBy: z.literal(OA_TAGGING),
	generatedAtTime: z.string(),
	invalidatedAtTime: z.iso.datetime({ offset: true }).optional().describe("When a person recalled the agent's tagging, which the agent doesn't propose again."),
});

export const taggingDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "tagging", plural: "taggings" },
	selectors: [TAGGING_DOMAIN],
	schema: TaggingSchema,
	description: "An annotation that tags a record, or a passage of one, with a concept, attributed to whoever tagged it.",
	topology: {
		persistedAs: TAGGING_LABEL,
		displayLabel: LinkRelations.HAS_BODY.rel,
		type: OA_ANNOTATION,
		subClassOf: [PROV_ENTITY],
		id: "id",
		accessLevel: ACCESS_BROADEST_FIRST,
		// One tagging for each tagger, record and concept.
		identity: [{ key: [LinkRelations.TARGET.rel, LinkRelations.HAS_BODY.rel, LinkRelations.ATTRIBUTED_TO.rel] }],
		// The claim a tagging states is its record and concept, whoever tagged it, so a correction of one tagger's tagging names every tagging of them.
		claim: { key: [LinkRelations.TARGET.rel, LinkRelations.HAS_BODY.rel] },
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			motivatedBy: LinkRelations.MOTIVATED_BY.rel,
			generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
			invalidatedAtTime: LinkRelations.INVALIDATED_AT_TIME.rel,
		},
		edges: {
			// The tagged record, or a passage of it; a tagging isn't read more widely than what it tags.
			[LinkRelations.TARGET.rel]: { rel: LinkRelations.TARGET.rel, range: RESOURCE_LABEL, functional: true, boundsLevel: true },
			[LinkRelations.HAS_BODY.rel]: { rel: LinkRelations.HAS_BODY.rel, range: CONCEPT_LABEL, functional: true, addsTo: true },
			// Who tagged: a principal or an agent, whose record the store may not hold, and who alone removes the tagging.
			[LinkRelations.ATTRIBUTED_TO.rel]: {
				rel: LinkRelations.ATTRIBUTED_TO.rel,
				range: RESOURCE_LABEL,
				reference: true,
				functional: true,
				maker: MAKER.writer,
				removedByMaker: true,
			},
		},
	},
});

/** A concept as a store reads it. */
export const ConceptRecord = { label: CONCEPT_LABEL, schema: ConceptSchema } satisfies TRecordType<z.ZodType>;
/** A tagging as a store reads it. */
export const TaggingRecord = { label: TAGGING_LABEL, schema: TaggingSchema } satisfies TRecordType<z.ZodType>;
