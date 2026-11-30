import * as z from "zod";
import {
	ACCESS_BROADEST_FIRST,
	AccessLevelSchema,
	AccessQueryLevelSchema,
	HELD_BY,
	LinkRelations,
	PersistedVertexSchema,
	type TDomainDefinition,
} from "../../domains/resources.js";
import { PROV_ACTIVITY } from "../../domains/vocabularies.js";
import { declareDomain } from "../../domains/declared-at.js";

/** Maximum number of read/write access entries held in a store's in-memory ring buffer. */
export const ACCESS_RING_CAPACITY = 1000;

/** Persisted label of the in-memory store-access ring domain read through `graphQuery`. */
export const STORE_ACCESS_LABEL = "StoreAccess";
const STORE_ACCESS_DOMAIN = "store-access";

/** Whether an entry in the access ring came from a read or a write. */
export const ACCESS_KIND = { read: "read", write: "write" } as const;
export const AccessKindSchema = z.enum([ACCESS_KIND.read, ACCESS_KIND.write]);
export type TAccessKind = z.output<typeof AccessKindSchema>;

/** Which access kinds a recency query reads. */
export const ACCESS_SCOPE = { both: "both", reads: "reads", writes: "writes" } as const;
export const AccessScopeSchema = z.enum([ACCESS_SCOPE.both, ACCESS_SCOPE.reads, ACCESS_SCOPE.writes]);
export type TAccessScope = z.output<typeof AccessScopeSchema>;

/** Fields of a `StoreAccess` record returned by `graphQuery`. */
export const STORE_ACCESS_FIELD = {
	id: "id",
	accessKind: "accessKind",
	accessedLabel: "accessedLabel",
	accessedId: "accessedId",
	generatedAtTime: "generatedAtTime",
	accessLevel: "accessLevel",
} as const;

/** One read or write observed by a store. */
export const AccessEntrySchema = z.object({ kind: AccessKindSchema, label: z.string(), id: z.string(), accessLevel: AccessLevelSchema, at: z.number().int() });
export type TAccessEntry = z.output<typeof AccessEntrySchema>;

/** Schema of a `StoreAccess` record as `graphQuery` returns it. */
export const StoreAccessSchema = PersistedVertexSchema.extend({
	[STORE_ACCESS_FIELD.id]: z.string(),
	[STORE_ACCESS_FIELD.accessKind]: AccessKindSchema,
	[STORE_ACCESS_FIELD.accessedLabel]: z.string(),
	[STORE_ACCESS_FIELD.accessedId]: z.string(),
	[STORE_ACCESS_FIELD.generatedAtTime]: z.string(),
});
export type TStoreAccess = z.output<typeof StoreAccessSchema>;

/** Page schema returned by `graphQuery` over `StoreAccess`. */
export const StoreAccessPageSchema = z.object({ vertices: z.array(StoreAccessSchema) });

/** Builds a `graphQuery` JSON payload for `StoreAccess` from recency parameters and an access level. */
export function storeAccessQueryJson(opts: TRecentAccessParams, accessLevel: z.output<typeof AccessQueryLevelSchema>): string {
	const clauses: string[] = [];
	if (opts.scope === ACCESS_SCOPE.reads) clauses.push(`${STORE_ACCESS_FIELD.accessKind} value "${ACCESS_KIND.read}"`);
	else if (opts.scope === ACCESS_SCOPE.writes) clauses.push(`${STORE_ACCESS_FIELD.accessKind} value "${ACCESS_KIND.write}"`);
	if (opts.since !== undefined) clauses.push(`${STORE_ACCESS_FIELD.generatedAtTime} some xsd:dateTime[>= "${new Date(opts.since).toISOString()}"]`);
	return JSON.stringify({
		label: STORE_ACCESS_LABEL,
		limit: opts.limit,
		[STORE_ACCESS_FIELD.accessLevel]: accessLevel,
		...(clauses.length > 0 ? { expression: clauses.join(" and ") } : {}),
	});
}

/** Converts a `StoreAccess` vertex returned by `graphQuery` into a `TAccessEntry`. */
export function storeAccessToEntry(vertex: TStoreAccess, fallbackLevel: z.output<typeof AccessLevelSchema>): TAccessEntry {
	const level = vertex[STORE_ACCESS_FIELD.accessLevel];
	return {
		kind: vertex[STORE_ACCESS_FIELD.accessKind],
		label: vertex[STORE_ACCESS_FIELD.accessedLabel],
		id: vertex[STORE_ACCESS_FIELD.accessedId],
		accessLevel: level === undefined ? fallbackLevel : level,
		at: Date.parse(vertex[STORE_ACCESS_FIELD.generatedAtTime]),
	};
}

/** Parameters of a recent-access read: how many entries, earliest epoch ms, which kinds, and the caller's access level. */
export const RecentAccessOptsSchema = z.object({
	limit: z.number().int().positive(),
	since: z.number().int().nonnegative().optional(),
	scope: AccessScopeSchema,
	accessLevel: AccessQueryLevelSchema,
});
export type TRecentAccessOpts = z.output<typeof RecentAccessOptsSchema>;
export type TRecentAccessParams = Pick<TRecentAccessOpts, "limit" | "since" | "scope">;

const TEXT_COLUMN = "TEXT";

/** Domain definition for `StoreAccess`, held in memory and queried through `graphQuery`, `since`, and `limitedTo`. */
export const storeAccessDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [STORE_ACCESS_DOMAIN],
	schema: StoreAccessSchema,
	description: "A recent read or write observed by the store, held in an in-memory ring buffer.",
	topology: {
		persistedAs: STORE_ACCESS_LABEL,
		type: PROV_ACTIVITY,
		id: STORE_ACCESS_FIELD.id,
		heldBy: HELD_BY.inMemoryStore,
		instrumentation: true,
		observesActuality: true,
		accessLevel: ACCESS_BROADEST_FIRST,
		properties: {
			[STORE_ACCESS_FIELD.id]: LinkRelations.IDENTIFIER.rel,
			[STORE_ACCESS_FIELD.accessKind]: LinkRelations.TAG.rel,
			[STORE_ACCESS_FIELD.accessedLabel]: LinkRelations.CONTEXT.rel,
			[STORE_ACCESS_FIELD.accessedId]: LinkRelations.VALUE.rel,
			[STORE_ACCESS_FIELD.generatedAtTime]: LinkRelations.GENERATED_AT_TIME.rel,
			[STORE_ACCESS_FIELD.accessLevel]: LinkRelations.ACCESS_LEVEL.rel,
		},
		sortColumns: { [STORE_ACCESS_FIELD.generatedAtTime]: TEXT_COLUMN, [STORE_ACCESS_FIELD.accessKind]: TEXT_COLUMN },
	},
});
