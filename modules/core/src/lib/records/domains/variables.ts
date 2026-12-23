/**
 * Declares a variable: a named value a feature sets, held in core's in-memory store. The variable's record links each step
 * that set it through `prov:wasGeneratedBy`. A secret's record holds the obscured value.
 */
import { PROV_ENTITY } from "../../domains/vocabularies.js";
import * as z from "zod";
import { ACCESS_BROADEST_FIRST, EDGE, HELD_BY, LinkRelations, PersistedVertexSchema, SEQ_PATH_LABEL, type TDomainDefinition } from "../../domains/resources.js";
import { SHARED_GRAPH } from "../../steps/domains/quad-types.js";
import { DOMAIN_LABEL } from "./domain-record.js";
import { declareDomain } from "../../domains/declared-at.js";
import type { TTypeLevels } from "../../domains/domain-topology.js";

const VARIABLE_DOMAIN = "variable";

/** The fields of a variable's record. */
export const VARIABLE_FIELD = {
	name: "name",
	domain: "domain",
	value: "value",
	origin: "origin",
	readonly: "readonly",
	secret: "secret",
	generatedAtTime: "generatedAtTime",
	accessLevel: "accessLevel",
} as const;

export const VariableSchema = PersistedVertexSchema.extend({
	[VARIABLE_FIELD.name]: z.string(),
	[VARIABLE_FIELD.domain]: z.string(),
	[VARIABLE_FIELD.value]: z.unknown(),
	[VARIABLE_FIELD.origin]: z.string(),
	[VARIABLE_FIELD.readonly]: z.boolean().optional(),
	[VARIABLE_FIELD.secret]: z.boolean().optional(),
	[VARIABLE_FIELD.generatedAtTime]: z.string(),
});

export type TVariable = z.infer<typeof VariableSchema>;

/** The levels a variable is written at: the read ceiling of the step that set it, which can be any level. */
export const VARIABLE_LEVELS: TTypeLevels = { type: SHARED_GRAPH, levels: ACCESS_BROADEST_FIRST };

export const variableDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [VARIABLE_DOMAIN],
	schema: VariableSchema,
	description: "A named value a feature set, with its domain and origin. It links each step that set it.",
	topology: {
		persistedAs: SHARED_GRAPH,
		type: PROV_ENTITY,
		id: VARIABLE_FIELD.name,
		heldBy: HELD_BY.inMemoryStore,
		instrumentation: true,
		observesActuality: true,
		accessLevel: VARIABLE_LEVELS.levels,
		displayLabel: VARIABLE_FIELD.name,
		properties: {
			[VARIABLE_FIELD.name]: LinkRelations.IDENTIFIER.rel,
			[VARIABLE_FIELD.value]: LinkRelations.VALUE.rel,
			[VARIABLE_FIELD.origin]: LinkRelations.TAG.rel,
			[VARIABLE_FIELD.readonly]: LinkRelations.TAG.rel,
			[VARIABLE_FIELD.secret]: LinkRelations.TAG.rel,
			[VARIABLE_FIELD.generatedAtTime]: LinkRelations.GENERATED_AT_TIME.rel,
			[VARIABLE_FIELD.accessLevel]: LinkRelations.ACCESS_LEVEL.rel,
		},
		// A filter reads the variables of one domain.
		sortColumns: { [VARIABLE_FIELD.domain]: "TEXT" },
		edges: {
			[EDGE.wasGeneratedBy]: { rel: LinkRelations.WAS_GENERATED_BY.rel, range: SEQ_PATH_LABEL, reference: true },
			[VARIABLE_FIELD.domain]: { rel: LinkRelations.CONTEXT.rel, range: DOMAIN_LABEL, reference: true },
		},
	},
});
