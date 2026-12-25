import * as z from "zod";
import {
	ACCESS_BROADEST_FIRST,
	AccessLevelSchema,
	AccessQueryLevelSchema,
	HELD_BY,
	LinkRelations,
	PersistedVertexSchema,
	RESOURCE_LABEL,
	type TDomainDefinition,
} from "../../domains/resources.js";
import { PROV_ACTIVITY } from "../../domains/vocabularies.js";
import { declareDomain } from "../../domains/declared-at.js";
import { referencedNames, type TRecordName } from "./unit.js";

/** Maximum number of accesses of one level a store's ring holds, and of accesses a reader is given. */
export const ACCESS_RING_CAPACITY = 1000;

/** Persisted label of the in-memory store-access ring domain read through `graphQuery`. */
export const STORE_ACCESS_LABEL = "StoreAccess";
const STORE_ACCESS_DOMAIN = "store-access";

/** Whether an entry in the access ring came from a read or a write. */
export const ACCESS_KIND = { read: "read", write: "write" } as const;
export const AccessKindSchema = z.enum([ACCESS_KIND.read, ACCESS_KIND.write]);

/** Which access kinds a recency query reads. */
export const ACCESS_SCOPE = { both: "both", reads: "reads", writes: "writes" } as const;
export const AccessScopeSchema = z.enum([ACCESS_SCOPE.both, ACCESS_SCOPE.reads, ACCESS_SCOPE.writes]);
export type TAccessScope = z.output<typeof AccessScopeSchema>;

/** Fields of a `StoreAccess` record returned by `graphQuery`. */
export const STORE_ACCESS_FIELD = { id: "id", accessKind: "accessKind", accessed: "accessed", generatedAtTime: "generatedAtTime", accessLevel: "accessLevel" } as const;

/** One read or write observed by a store. */
export const AccessEntrySchema = z.object({ kind: AccessKindSchema, label: z.string(), id: z.string(), accessLevel: AccessLevelSchema, at: z.number().int() });
export type TAccessEntry = z.output<typeof AccessEntrySchema>;

/** An access as a ring holds it: with the count of the accesses of its level the ring recorded before it, so a reader of one level can't tell from
 *  the counts how many accesses of a narrower level lie between two it reads. */
export type THeldAccess = TAccessEntry & { serial: number };

/** The digits an access's serial is written with in its id, so ids of one time sort in the order the ring recorded them. */
const SERIAL_DIGITS = 15;

/** Returns the id of an access's record: its time, its level's serial, its level, and what it read or wrote. The id names the access for as long as its ring holds it. */
export const storeAccessId = ({ kind, label, id, at, accessLevel, serial }: THeldAccess): string =>
	`${new Date(at).toISOString()}:${String(serial).padStart(SERIAL_DIGITS, "0")}:${accessLevel}:${kind}:${label}:${id}`;

/** Schema of a `StoreAccess` record as `graphQuery` returns it. */
export const StoreAccessSchema = PersistedVertexSchema.extend({
	[STORE_ACCESS_FIELD.id]: z.string(),
	[STORE_ACCESS_FIELD.accessKind]: AccessKindSchema,
	[STORE_ACCESS_FIELD.generatedAtTime]: z.string(),
	[STORE_ACCESS_FIELD.accessLevel]: AccessLevelSchema,
});

/** A `StoreAccess` record as a page states it: its fields, with the record it accessed as the reference of its edge. */
const StoreAccessVertexSchema = StoreAccessSchema.extend({ [STORE_ACCESS_FIELD.accessed]: z.unknown().transform((stated, ctx) => accessedIn(stated, ctx)) });
export type TStoreAccessVertex = z.output<typeof StoreAccessVertexSchema>;

/** Why a `StoreAccess` record that doesn't reference one record isn't read. */
export const ACCESSED_UNREAD = "the access states no single record it accessed";
function accessedIn(stated: unknown, ctx: z.RefinementCtx): TRecordName {
	const [name, ...others] = referencedNames(stated);
	if (name !== undefined && others.length === 0) return name;
	ctx.addIssue({ code: "custom", message: ACCESSED_UNREAD });
	return z.NEVER;
}

/** Page schema returned by `graphQuery` over `StoreAccess`. */
export const StoreAccessPageSchema = z.object({ vertices: z.array(StoreAccessVertexSchema) });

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
export function storeAccessToEntry(vertex: TStoreAccessVertex): TAccessEntry {
	return {
		kind: vertex[STORE_ACCESS_FIELD.accessKind],
		...vertex[STORE_ACCESS_FIELD.accessed],
		accessLevel: vertex[STORE_ACCESS_FIELD.accessLevel],
		at: Date.parse(vertex[STORE_ACCESS_FIELD.generatedAtTime]),
	};
}

/** Parameters of a recent-access read: how many entries, the earliest and the latest epoch ms, which kinds, and the caller's access level. */
export const RecentAccessOptsSchema = z.object({
	limit: z.number().int().positive(),
	since: z.number().int().nonnegative().optional(),
	until: z.number().int().nonnegative().optional(),
	scope: AccessScopeSchema,
	accessLevel: AccessQueryLevelSchema,
});
export type TRecentAccessOpts = z.output<typeof RecentAccessOptsSchema>;
export type TRecentAccessParams = Pick<TRecentAccessOpts, "limit" | "since" | "scope">;

const TEXT_COLUMN = "TEXT";

/** Domain definition for `StoreAccess`, held in memory and queried through `graphQuery`, `since`, and `limitedTo`. */
export const storeAccessDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "store access", plural: "store accesses" },
	selectors: [STORE_ACCESS_DOMAIN],
	schema: StoreAccessSchema,
	description: "A recent read or write observed by the store, held in an in-memory ring buffer.",
	topology: {
		persistedAs: STORE_ACCESS_LABEL,
		displayLabel: STORE_ACCESS_FIELD.accessed,
		type: PROV_ACTIVITY,
		id: STORE_ACCESS_FIELD.id,
		heldBy: HELD_BY.accessRing,
		instrumentation: true,
		observesActuality: true,
		accessLevel: ACCESS_BROADEST_FIRST,
		properties: {
			[STORE_ACCESS_FIELD.id]: LinkRelations.IDENTIFIER.rel,
			[STORE_ACCESS_FIELD.accessKind]: LinkRelations.TAG.rel,
			[STORE_ACCESS_FIELD.generatedAtTime]: LinkRelations.GENERATED_AT_TIME.rel,
			[STORE_ACCESS_FIELD.accessLevel]: LinkRelations.ACCESS_LEVEL.rel,
		},
		edges: { [STORE_ACCESS_FIELD.accessed]: { rel: LinkRelations.USED.rel, range: RESOURCE_LABEL, reference: true, composed: true } },
		sortColumns: { [STORE_ACCESS_FIELD.generatedAtTime]: TEXT_COLUMN, [STORE_ACCESS_FIELD.accessKind]: TEXT_COLUMN },
	},
});
