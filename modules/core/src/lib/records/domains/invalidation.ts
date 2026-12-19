/**
 * The staleness engine's records (reactive-proof-graph.md, "Design note: the staleness engine"). An `Invalidation` states that a write
 * ended a record as current: at depth 0 the written record itself, and at a greater depth a derivation that depends on it through a
 * dependency relation, which then reads as stale. A `StandingQuery` is a read statement a subscriber registers, evaluated again within
 * the subscriber's read level whenever a write generates a key its last evaluation read. Both are queued schema.org Actions over core's
 * queue, so a reader of the store reads how each one stands, and a ticker attempts the due ones.
 */
import * as z from "zod";
import { ACCESS_BROADEST_FIRST, readMoreWidely, type AccessLevel } from "../../domains/access-levels.js";
import { PersistedVertexSchema, RESOURCE_LABEL } from "../../domains/resource-identity.js";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { declareDomain } from "../../domains/declared-at.js";
import { contentAddress } from "../../domains/content-address.js";
import { VERDICT } from "../../domains/protocol.js";
import { EARL_INFO, HAIBUN_URN, PROV_AT_TIME, PROV_INVALIDATION, STANDING_QUERY_TERMS, WAYPOINT_TERMS } from "../../domains/vocabularies.js";
import type { TDomainDefinition } from "../../domains/domain-definition.js";
import type { TRecordType } from "../../steps/domains/quad-types.js";
import { StatedStatementSchema } from "../../steps/domains/statement-value.js";
import { QUEUED_PROPERTIES, QUEUED_REFUSAL_CHECK, QUEUED_SORT_COLUMNS, QueuedFields, type TQueue } from "./queue.js";
import { curieOf, type TRecordName } from "./unit.js";

/** The persisted types of the staleness engine. */
export const INVALIDATION_LABEL = "Invalidation";
export const STANDING_QUERY_LABEL = "StandingQuery";

/** The most dependents one invalidation flags. An attempt that reads more refuses and flags none of them. */
export const INVALIDATION_FANOUT = 100;
/** The most dependency edges between a write and an invalidation it starts. An attempt that would write past it refuses. */
export const INVALIDATION_DEPTH = 8;
/** The most standing queries one write is matched against. An attempt that reads more refuses and makes none of them due. */
export const STANDING_QUERY_BOUND = 100;
/** The most step cells one tick dispatches again. A flagged cell past it in the same tick is refused and left flagged. */
export const REDISPATCH_BOUND = 20;

/** The edge of a standing query to the record of the step of its last evaluation, whose record holds the proof of its verdict. */
export const STANDING_QUERY_EDGE = { evaluatedBy: LinkRelations.WAS_GENERATED_BY.rel } as const;

/** The assertor of a standing query's evaluations: the staleness engine, which evaluates each standing query again after a write it read. */
export const STANDING_QUERY_ASSERTOR = { id: HAIBUN_URN.stalenessEngine, name: "haibun's staleness engine, which evaluates each standing query again after a write it read" };

/** The edges an invalidation writes: the record it ended as current, and the invalidation whose attempt wrote it. */
export const INVALIDATION_EDGE = { invalidated: LinkRelations.INVALIDATED.rel, wasInformedBy: LinkRelations.WAS_INFORMED_BY.rel } as const;

/** An invalidation, as a reader of the store reads it: the record it names by its type and id, the write's time, its depth and its level. */
export const InvalidationSchema = PersistedVertexSchema.extend({
	...QueuedFields,
	/** The persisted type of the record the write ended as current. */
	invalidatedType: z.string().min(1),
	/** The id of the record the write ended as current. */
	invalidatedId: z.string().min(1),
	/** When the write that started the invalidation was made. Every invalidation it starts states this time. */
	atTime: z.iso.datetime(),
	/** The dependency edges between the write and this invalidation: 0 for the written record, 1 for a record that depends on it. */
	depth: z.number().int().min(0).max(INVALIDATION_DEPTH),
	/** When the invalidation was written: at once for the write's own, and at the attempt of its parent for a dependent's. */
	generatedAtTime: z.iso.datetime(),
}).refine(...QUEUED_REFUSAL_CHECK);
export type TInvalidation = z.infer<typeof InvalidationSchema>;
export const InvalidationRecord = { label: INVALIDATION_LABEL, schema: InvalidationSchema } satisfies TRecordType<z.ZodType>;

/** A standing query, as a reader of the store reads it: the read statement it evaluates, as data with the line it renders as, and the
 *  verdict and the store keys of its last evaluation, which an unevaluated standing query doesn't state. Its edge `STANDING_QUERY_EDGE`
 *  names the step record of its last evaluation. Its queue's `endedAtTime` states when its last evaluation ended. Its level is the
 *  subscriber's read level. */
export const StandingQuerySchema = PersistedVertexSchema.extend({
	...QueuedFields,
	name: z.string().min(1),
	/** The statement the standing query evaluates, which dispatch reads, with its canonical line. */
	statement: StatedStatementSchema,
	/** The path, from the top of its repository, of the file that declares what it evaluates: a waypoint's rule, or the line that watches
	 *  the statement. Absent where the line that registered it stated no source a package holds. Its test case states the same path. */
	sourcePath: z.string().min(1).optional(),
	/** The verdict of its last evaluation. Absent where it hasn't been evaluated. */
	verdict: z.enum(VERDICT).optional(),
	/** Why its last evaluation's verdict isn't proved. Absent where it hasn't been evaluated, or its last evaluation proved it. */
	cause: z.string().min(1).optional(),
	/** The store keys its last evaluation read. Absent where it hasn't been evaluated. */
	readKeys: z.array(z.string()).optional(),
	/** When the subscriber registered it. */
	generatedAtTime: z.iso.datetime(),
})
	.refine(...QUEUED_REFUSAL_CHECK)
	.refine((query) => (query.verdict === undefined) === (query.readKeys === undefined), {
		message: "a standing query must have both a verdict and readKeys, or neither, as it has before its first evaluation",
	})
	.refine((query) => (query.cause === undefined) === (query.verdict === undefined || query.verdict === VERDICT.proved), {
		message: "a standing query must have a cause when its verdict is anything other than proved, and no cause otherwise",
	});
export type TStandingQuery = z.infer<typeof StandingQuerySchema>;
export const StandingQueryRecord = { label: STANDING_QUERY_LABEL, schema: StandingQuerySchema } satisfies TRecordType<z.ZodType>;

/** The id of the invalidation of `record` by the write at `atTime`: a content address of both, so a write that reaches one record
 *  through two dependency paths, or through a cycle, writes one invalidation of it. */
export const invalidationIdOf = (record: TRecordName, atTime: string): string => contentAddress(INVALIDATION_LABEL, [curieOf(record), atTime]);

/** The level of an invalidation that `parent`'s attempt writes of a dependent at `dependent`: the more restricted of the two, so a reader
 *  who doesn't read the upstream record doesn't read that it changed, and one who doesn't read the dependent doesn't read its staleness. */
export const invalidationLevel = (parent: AccessLevel, dependent: AccessLevel): AccessLevel => (readMoreWidely(parent, dependent) ? dependent : parent);

/** The pacing of the staleness engine's queues: twenty records a round, one attempt at a time, each held for a minute, and three attempts
 *  before a record fails, the first retry after a second. */
const ENGINE_PACING = { batch: 20, together: { most: 1 }, holdMs: 60_000, attempts: 3, retry: { firstMs: 1_000, mostMs: 60_000 } } as const;

export const INVALIDATION_QUEUE: TQueue<TInvalidation> = { label: INVALIDATION_LABEL, parse: (vertex) => InvalidationSchema.parse(vertex), ...ENGINE_PACING };
export const STANDING_QUERY_QUEUE: TQueue<TStandingQuery> = { label: STANDING_QUERY_LABEL, parse: (vertex) => StandingQuerySchema.parse(vertex), ...ENGINE_PACING };

/** The ticker that attempts the due invalidations and standing queries. */
export const STALENESS_TICKER_ID = "staleness";

const TEXT_COLUMN = "TEXT";

/** The domain of an invalidation, which a read of a record's staleness returns. */
export const DOMAIN_INVALIDATION = "invalidation";

/** The domain of a standing query, which the staleness engine evaluates and a line that applies a waypoint whose proof reads registers. */
export const standingQueryDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "standing query", plural: "standing queries" },
	selectors: ["standing-query"],
	schema: StandingQuerySchema,
	description:
		"A read statement that a subscriber registers at its read level. It is evaluated again whenever a record that its last evaluation read is written, so its verdict stays current with the store.",
	topology: {
		persistedAs: STANDING_QUERY_LABEL,
		plumbing: true,
		configuration: true,
		writtenByEngine: true,
		type: STANDING_QUERY_TERMS.StandingQuery,
		id: "id",
		accessLevel: ACCESS_BROADEST_FIRST,
		displayLabel: "name",
		properties: {
			...QUEUED_PROPERTIES,
			name: LinkRelations.NAME.rel,
			statement: { rel: LinkRelations.VALUE.rel, iri: STANDING_QUERY_TERMS.statement },
			sourcePath: LinkRelations.SOURCE_PATH.rel,
			verdict: { rel: LinkRelations.TAG.rel, iri: WAYPOINT_TERMS.verdict },
			// The cause is what the evaluation's EARL result states as its info.
			cause: { rel: LinkRelations.CONTENT.rel, iri: EARL_INFO },
			readKeys: { rel: LinkRelations.TAG.rel, iri: STANDING_QUERY_TERMS.readKeys },
			generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
		},
		edges: {
			[STANDING_QUERY_EDGE.evaluatedBy]: {
				rel: LinkRelations.WAS_GENERATED_BY.rel,
				iri: STANDING_QUERY_TERMS.evaluatedBy,
				range: SEQ_PATH_LABEL,
				reference: true,
				functional: true,
			},
		},
		// A waypoint's entry reads the standing queries of the waypoints it lists by their names.
		sortColumns: { ...QUEUED_SORT_COLUMNS, name: TEXT_COLUMN },
	},
});

export const INVALIDATION_DOMAINS: TDomainDefinition[] = [
	declareDomain({
		noun: { singular: "invalidation", plural: "invalidations" },
		selectors: [DOMAIN_INVALIDATION],
		schema: InvalidationSchema,
		description:
			"A PROV Invalidation: a write made a record no longer current. At depth 0 it names the record that was written. At a greater depth it names a record derived from that one, which is shown as stale until it is written again.",
		topology: {
			persistedAs: INVALIDATION_LABEL,
			plumbing: true,
			configuration: true,
			writtenByEngine: true,
			type: PROV_INVALIDATION,
			id: "id",
			accessLevel: ACCESS_BROADEST_FIRST,
			displayLabel: INVALIDATION_EDGE.invalidated,
			properties: {
				...QUEUED_PROPERTIES,
				invalidatedType: LinkRelations.VALUE.rel,
				invalidatedId: LinkRelations.IDENTIFIER.rel,
				atTime: { rel: LinkRelations.INVALIDATED_AT_TIME.rel, iri: PROV_AT_TIME },
				depth: { rel: LinkRelations.TAG.rel, iri: STANDING_QUERY_TERMS.depth },
				generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
			},
			edges: {
				[INVALIDATION_EDGE.invalidated]: { rel: LinkRelations.INVALIDATED.rel, range: RESOURCE_LABEL, reference: true, functional: true },
				[INVALIDATION_EDGE.wasInformedBy]: { rel: LinkRelations.WAS_INFORMED_BY.rel, range: INVALIDATION_LABEL, reference: true, functional: true },
			},
			sortColumns: { ...QUEUED_SORT_COLUMNS, invalidatedType: TEXT_COLUMN, invalidatedId: TEXT_COLUMN, atTime: "TIMESTAMPTZ" },
		},
	}),
	standingQueryDomainDefinition,
];
