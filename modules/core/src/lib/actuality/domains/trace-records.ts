/**
 * The records of a feature's trace beside its level record, which the plan of the features to run reads from the store: a version of a
 * source at a digest, which every feature that read the source at that digest used, and a feature's read of a store key, which names the
 * feature whose write the read returned. Beside them, the lines a config's backgrounds expand to, which a check of the config's sources reads
 * in place of loading the backgrounds again.
 */
import * as z from "zod";
import { ACCESS_BROADEST_FIRST, LinkRelations, PersistedVertexSchema, SEQ_PATH_LABEL, type TDomainDefinition, type TTypeLevels } from "../../domains/resources.js";
import { BACKGROUND_LINES_LABEL, SOURCE_VERSION_LABEL, STORE_READ_LABEL } from "../../domains/record-labels.js";
import { PROV_ENTITY, PROV_USAGE, TRACE_TERMS } from "../../domains/vocabularies.js";
import { EARL_LABEL } from "../../domains/earl.js";
import { declareDomain } from "../../domains/declared-at.js";
import { ACTUALITY_FIELD } from "./seq-path.js";

const SOURCE_VERSION_DOMAIN = "source-version";
const STORE_READ_DOMAIN = "store-read";
const BACKGROUND_LINES_DOMAIN = "background-lines";

/** The levels of a trace's records, which follow the levels of the feature's level record. */
export const SOURCE_VERSION_LEVELS: TTypeLevels = { type: SOURCE_VERSION_LABEL, levels: ACCESS_BROADEST_FIRST };
export const STORE_READ_LEVELS: TTypeLevels = { type: STORE_READ_LABEL, levels: ACCESS_BROADEST_FIRST };

export const SOURCE_VERSION_FIELD = { id: "id", source: "source", digest: "digest", generatedAtTime: "generatedAtTime" } as const;

/** A source at a digest: the source's key, as a trace states it (a dependency root, a stepper, a browser bundle or a feature's file), and its digest. */
export const SourceVersionSchema = PersistedVertexSchema.extend({
	[SOURCE_VERSION_FIELD.id]: z.string().min(1),
	[SOURCE_VERSION_FIELD.source]: z.string().min(1),
	[SOURCE_VERSION_FIELD.digest]: z.string().min(1),
	[SOURCE_VERSION_FIELD.generatedAtTime]: z.iso.datetime(),
});
export type TSourceVersion = z.infer<typeof SourceVersionSchema>;

export const STORE_READ_FIELD = { id: "id", key: "key", writtenBy: "writtenBy", actuality: ACTUALITY_FIELD, generatedAtTime: "generatedAtTime" } as const;
/** The edge of a store read to the level record of the feature that read the key. */
export const STORE_READ_EDGE = { isPartOf: "isPartOf" } as const;

/** A feature's read of a store key: the key, the path of the feature whose write it read where a feature of its actuality wrote the key
 *  before the read, and the actuality feature that read it, as its level record states it. Its edge names that level record. */
export const StoreReadSchema = PersistedVertexSchema.extend({
	[STORE_READ_FIELD.id]: z.string().min(1),
	[STORE_READ_FIELD.key]: z.string().min(1),
	[STORE_READ_FIELD.writtenBy]: z.string().min(1).optional(),
	[STORE_READ_FIELD.actuality]: z.string().min(1),
	[STORE_READ_FIELD.generatedAtTime]: z.iso.datetime(),
});
export type TStoreRead = z.infer<typeof StoreReadSchema>;

export const BACKGROUND_LINES_LEVELS: TTypeLevels = { type: BACKGROUND_LINES_LABEL, levels: ACCESS_BROADEST_FIRST };

export const BACKGROUND_LINES_FIELD = { id: "id", config: "config", options: "options", sources: "sources", digest: "digest", generatedAtTime: "generatedAtTime" } as const;

/** The lines a config's backgrounds expand to under its options: the config by the id of its test subject, the digest of the options and environment
 *  the backgrounds were loaded under, the digest of the sources they were loaded from, and the digest of the lines. A store holds one for
 *  each config and options, which a later load replaces. */
export const BackgroundLinesSchema = PersistedVertexSchema.extend({
	[BACKGROUND_LINES_FIELD.id]: z.string().min(1),
	[BACKGROUND_LINES_FIELD.config]: z.string().min(1),
	[BACKGROUND_LINES_FIELD.options]: z.string().min(1),
	[BACKGROUND_LINES_FIELD.sources]: z.string().min(1),
	[BACKGROUND_LINES_FIELD.digest]: z.string().min(1),
	[BACKGROUND_LINES_FIELD.generatedAtTime]: z.iso.datetime(),
});
export type TBackgroundLines = z.infer<typeof BackgroundLinesSchema>;

export const TRACE_RECORD_DOMAINS: TDomainDefinition[] = [
	declareDomain({
		noun: { singular: "background lines", plural: "background lines" },
		selectors: [BACKGROUND_LINES_DOMAIN],
		schema: BackgroundLinesSchema,
		description: "The lines a config's backgrounds expand to under its options, by their digest, with the digest of the sources they were loaded from.",
		topology: {
			persistedAs: BACKGROUND_LINES_LABEL,
			accessLevel: BACKGROUND_LINES_LEVELS.levels,
			type: TRACE_TERMS.BackgroundLines,
			subClassOf: PROV_ENTITY,
			id: BACKGROUND_LINES_FIELD.id,
			displayLabel: BACKGROUND_LINES_FIELD.config,
			instrumentation: true,
			observesActuality: true,
			properties: {
				[BACKGROUND_LINES_FIELD.id]: LinkRelations.IDENTIFIER.rel,
				[BACKGROUND_LINES_FIELD.options]: { rel: LinkRelations.VALUE.rel, iri: TRACE_TERMS.optionsDigest },
				[BACKGROUND_LINES_FIELD.sources]: { rel: LinkRelations.TEXT_DIGEST.rel, iri: TRACE_TERMS.sourcesDigest },
				[BACKGROUND_LINES_FIELD.digest]: LinkRelations.TEXT_DIGEST.rel,
				[BACKGROUND_LINES_FIELD.generatedAtTime]: LinkRelations.GENERATED_AT_TIME.rel,
			},
			// The config is a test subject, whose record the store may not hold before the config's first run.
			edges: { [BACKGROUND_LINES_FIELD.config]: { rel: LinkRelations.TARGET.rel, iri: TRACE_TERMS.config, range: EARL_LABEL.testSubject, reference: true, functional: true } },
			sortColumns: { [BACKGROUND_LINES_FIELD.generatedAtTime]: "TIMESTAMPTZ" },
		},
	}),
	declareDomain({
		noun: { singular: "source version", plural: "source versions" },
		selectors: [SOURCE_VERSION_DOMAIN],
		schema: SourceVersionSchema,
		description: "A source at a digest, which each feature that read the source at that digest used.",
		topology: {
			persistedAs: SOURCE_VERSION_LABEL,
			accessLevel: SOURCE_VERSION_LEVELS.levels,
			type: TRACE_TERMS.SourceVersion,
			subClassOf: PROV_ENTITY,
			id: SOURCE_VERSION_FIELD.id,
			displayLabel: SOURCE_VERSION_FIELD.source,
			instrumentation: true,
			observesActuality: true,
			properties: {
				[SOURCE_VERSION_FIELD.id]: LinkRelations.IDENTIFIER.rel,
				[SOURCE_VERSION_FIELD.source]: { rel: LinkRelations.VALUE.rel, iri: TRACE_TERMS.source },
				[SOURCE_VERSION_FIELD.digest]: LinkRelations.TEXT_DIGEST.rel,
				[SOURCE_VERSION_FIELD.generatedAtTime]: LinkRelations.GENERATED_AT_TIME.rel,
			},
			sortColumns: { [SOURCE_VERSION_FIELD.generatedAtTime]: "TIMESTAMPTZ" },
		},
	}),
	declareDomain({
		noun: { singular: "store read", plural: "store reads" },
		selectors: [STORE_READ_DOMAIN],
		schema: StoreReadSchema,
		description: "A feature's read of a store key, with the feature whose write the read returned.",
		topology: {
			persistedAs: STORE_READ_LABEL,
			accessLevel: STORE_READ_LEVELS.levels,
			type: PROV_USAGE,
			id: STORE_READ_FIELD.id,
			displayLabel: STORE_READ_FIELD.key,
			instrumentation: true,
			observesActuality: true,
			properties: {
				[STORE_READ_FIELD.id]: LinkRelations.IDENTIFIER.rel,
				[STORE_READ_FIELD.key]: { rel: LinkRelations.VALUE.rel, iri: TRACE_TERMS.storeKey },
				[STORE_READ_FIELD.writtenBy]: { rel: LinkRelations.VALUE.rel, iri: TRACE_TERMS.writtenBy },
				[STORE_READ_FIELD.actuality]: LinkRelations.CONTEXT.rel,
				[STORE_READ_FIELD.generatedAtTime]: LinkRelations.GENERATED_AT_TIME.rel,
			},
			edges: { [STORE_READ_EDGE.isPartOf]: { rel: LinkRelations.PART_OF.rel, range: SEQ_PATH_LABEL, reference: true, functional: true } },
			// A reader of a run's evidence reads the store reads of each of its features by the actuality feature that read them.
			sortColumns: { [STORE_READ_FIELD.actuality]: "TEXT", [STORE_READ_FIELD.generatedAtTime]: "TIMESTAMPTZ" },
		},
	}),
];
