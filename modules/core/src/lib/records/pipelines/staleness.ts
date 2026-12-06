/**
 * The staleness engine over a store (reactive-proof-graph.md, "Design note: the staleness engine"). A written record whose dependents
 * or standing queries read it joins the queue as an invalidation within the write's transaction. A tick attempts each due invalidation:
 * it reads the records that depend on the invalidated one and writes an invalidation of each, which flags it stale, and at depth 0 it
 * makes due each standing query that read the written record at a level that reads it. The tick then evaluates each due standing query.
 * A tick attempts each queue one level at a time, within a reader at that level, so what a standing query's evaluation reads, the
 * queue's writes of each record and their announcements state that level.
 */
import { Access, ACCESS_BROADEST_FIRST, statedLevel, type AccessLevel } from "../../domains/access-levels.js";
import type { TVerdict } from "../../domains/protocol.js";
import { writtenLevel } from "../../domains/capability-context.js";
import type { TStatedStatement } from "../../steps/domains/statement-value.js";
import type { TRegisteredDomain } from "../../domains/domain-definition.js";
import { writeKeysOf } from "../../actuality/derivations/store-keys.js";
import type { TAttemptOutcome, TQueue, TQueued, TQueueTick } from "../domains/queue.js";
import { WRITE_VERB, type TNode, type TRecordName } from "../domains/unit.js";
import type { TUnitParts } from "../derivations/unit-parts.js";
import {
	INVALIDATION_FANOUT,
	INVALIDATION_LABEL,
	INVALIDATION_QUEUE,
	InvalidationSchema,
	STANDING_QUERY_BOUND,
	STANDING_QUERY_LABEL,
	STANDING_QUERY_QUEUE,
	StandingQuerySchema,
	type TInvalidation,
	type TStandingQuery,
} from "../domains/invalidation.js";
import {
	childInvalidations,
	dueQuery,
	registeredQuery,
	rootInvalidation,
	standingQueriesRefused,
	subscriptionsMatching,
	stalenessDeclarations,
	STANDING_QUERY_LEVELS,
	writeOf,
	type TStalenessDeclarations,
} from "../derivations/dependencies.js";
import { attemptDue, type TQueueAt, type TQueueStore } from "./queue.js";
import { writeAll, writeUnlessChanged } from "./write-many.js";
import { recordOf } from "./record-reads.js";
import { pageBound } from "../../steps/domains/quad-types.js";

/** A standing query's evaluation: the verdict of the statement it holds, and the store keys the statement's steps read. */
export type TEvaluation = { readonly verdict: TVerdict; readonly readKeys: readonly string[] };

/**
 * What the engine runs with: the store, the registered domains it reads dependencies from, the time, and three boundaries its caller holds.
 * - `atLevel` runs work as a reader at a level alone, so its reads are bounded at the level, and its writes and their announcements state it.
 * - `asInstance` runs a read without the ceiling of the call that writes, so a write's dependents are read whatever its writer reads.
 * - `evaluate` evaluates the statement a standing query holds within the call in force and returns its verdict and the keys it read.
 *   It throws the refusal of a statement that isn't a read, which the queue writes as the attempt's refusal.
 */
export type TStalenessPorts = {
	readonly store: TQueueStore;
	readonly domains: Readonly<Record<string, TRegisteredDomain>>;
	readonly now: () => Date;
	readonly atLevel: <T>(level: AccessLevel, work: () => Promise<T>) => Promise<T>;
	readonly asInstance: <T>(read: () => Promise<T>) => Promise<T>;
	readonly evaluate: (query: TStandingQuery) => Promise<TEvaluation>;
};

/** Reads at most `limit` records that reach `record` through a dependency relation, each with the relations that reach it. */
async function reachingRecords(ports: TStalenessPorts, { relations }: TStalenessDeclarations, record: TRecordName, limit: number): Promise<readonly Record<string, unknown>[]> {
	if (relations.length === 0) return [];
	return (await ports.store.readRecords({ references: { label: record.label, id: record.id, via: [...relations] }, bound: pageBound(limit), skipCount: true })).vertices;
}

/** Reads the standing queries, at most one past `STANDING_QUERY_BOUND`, so a caller reads whether there are more than the bound. */
async function standingQueries(ports: TStalenessPorts): Promise<TStandingQuery[]> {
	const { vertices } = await ports.store.readRecords({ label: STANDING_QUERY_LABEL, bound: pageBound(STANDING_QUERY_BOUND + 1), skipCount: true });
	return vertices.map((vertex) => StandingQuerySchema.parse(vertex));
}

/** The latest invalidation that names `record`, by the time of the write that started it, among those the call in force reads. */
async function latestInvalidation(store: TQueueStore, record: TRecordName): Promise<TInvalidation | undefined> {
	const filters = [
		{ predicate: "invalidatedType", operator: "eq" as const, value: record.label },
		{ predicate: "invalidatedId", operator: "eq" as const, value: record.id },
	];
	const { vertices } = await store.readRecords({ label: INVALIDATION_LABEL, filters, sortBy: "atTime", sortOrder: "desc", bound: pageBound(1), skipCount: true });
	const [latest] = vertices;
	return latest === undefined ? undefined : InvalidationSchema.parse(latest);
}

/** The record of the standing query `name` for `statement`, at the level the store writes a standing query of the call in force, due at
 *  `now`. */
export const watchedQuery = (name: string, statement: TStatedStatement, now: Date): TNode => registeredQuery(name, statement, writtenLevel(STANDING_QUERY_LEVELS), now);

/** Whether `latest`, the latest invalidation of a record, states the record stale: a write of a record it depends on started it, and
 *  the record's own write didn't. */
const flagsStale = (latest: TInvalidation | undefined): latest is TInvalidation => latest !== undefined && latest.depth > 0;

// X-DECISION: a write's own invalidation is private, so a reader below that level doesn't read it. Whether a record the reader reads as
// flagged was written again is read as the instance, which states to the reader only that a record it reads was written.
/** The invalidation that states `record` stale to the call in force: the latest that names it among those the call reads, where a write
 *  of a record it depends on started that invalidation and the record wasn't written again since. Undefined where the record is
 *  current, or the call doesn't read an invalidation of it. */
export async function staleInvalidation(ports: TStalenessPorts, record: TRecordName): Promise<TInvalidation | undefined> {
	const flagged = await latestInvalidation(ports.store, record);
	if (!flagsStale(flagged)) return undefined;
	return flagsStale(await ports.asInstance(() => latestInvalidation(ports.store, record))) ? flagged : undefined;
}

// X-DECISION: a write of a record an invalidation flags stale joins the queue, so its own invalidation at depth 0 states that it was
// written again, which reads it current, whether or not a record depends on it.
/** What a written unit joins the queue with, read as the instance before the unit's transaction opens: its root invalidation, where the
 *  unit's record takes part and a record reaches it through a dependency relation, an invalidation flags it stale, or a standing query
 *  read a key the write generates. A created record has no dependents yet and isn't flagged, so a create is matched against the standing
 *  queries alone. */
export async function invalidationOfWrite(ports: TStalenessPorts, unit: TUnitParts): Promise<readonly TNode[]> {
	const { record, verb } = unit;
	const declarations = stalenessDeclarations(ports.domains);
	if (!declarations.starts(record.label)) return [];
	return await ports.asInstance(async () => {
		const rewritten = verb !== WRITE_VERB.create;
		const depended = rewritten && (await reachingRecords(ports, declarations, record, 1)).length > 0;
		const flagged = rewritten && !depended && flagsStale(await latestInvalidation(ports.store, record));
		const keys = new Set(writeKeysOf(record.label, record.id));
		const starts = depended || flagged || (await standingQueries(ports)).some(({ readKeys }) => readKeys !== undefined && readKeys.some((key) => keys.has(key)));
		// U-DECISION: the root is private, since it states which record was written; each invalidation of a dependent states the level
		// of what its reader reads changed.
		return starts ? [rootInvalidation(record, ports.now(), Access.private)] : [];
	});
}

/** Writes `nodes` through `write`, the nodes of each level within a reader at that level, the most restricted level first, so a write
 *  and its announcement state the level of the record written, and a caller that reads at one level writes at it. */
async function atEachLevel(ports: TStalenessPorts, nodes: readonly TNode[], write: (nodes: readonly TNode[]) => Promise<unknown>): Promise<void> {
	for (const level of ACCESS_BROADEST_FIRST) {
		const atLevel = nodes.filter(({ accessLevel }) => accessLevel === level);
		if (atLevel.length > 0) await ports.atLevel(level, () => write(atLevel));
	}
}

/** Attempts `invalidation` within the reader at its level. Reads as the instance the record it invalidated and the records that depend
 *  on it, writes an invalidation of each dependent at its level, and, for a write's own invalidation, makes due each standing query the
 *  write reaches. A record the store no longer holds has nothing to flag. Refuses a set of dependents or of standing queries past its
 *  bound, as a refusal whose cause states the bound and whose remedy opens the upstream record. */
export async function attemptInvalidation(ports: TStalenessPorts, invalidation: TInvalidation): Promise<TAttemptOutcome> {
	const record = { label: invalidation.invalidatedType, id: invalidation.invalidatedId };
	const held = await ports.asInstance(() => recordOf(ports.store, record.label, record.id));
	if (held === undefined) return { completed: true };
	const level = statedLevel(held.accessLevel);
	const declarations = stalenessDeclarations(ports.domains);
	const reaching = await ports.asInstance(() => reachingRecords(ports, declarations, record, INVALIDATION_FANOUT + 1));
	const dependents = reaching.flatMap((vertex) => {
		const dependent = declarations.dependentOf(vertex);
		return dependent === undefined ? [] : [dependent];
	});
	const children = childInvalidations(invalidation, invalidation.depth === 0 ? level : invalidation.accessLevel, reaching.length, dependents, ports.now());
	if ("refused" in children) return { completed: false, ...children, again: false };
	await atEachLevel(ports, children.nodes, (nodes) =>
		writeUnlessChanged(
			ports.store,
			nodes.map((node) => ({ verb: WRITE_VERB.create, node })),
		),
	);
	if (invalidation.depth > 0) return { completed: true };
	const queries = await ports.asInstance(() => standingQueries(ports));
	if (queries.length > STANDING_QUERY_BOUND) return { completed: false, ...standingQueriesRefused(record, queries.length), again: false };
	const due = subscriptionsMatching(writeOf(record, level), queries).map((query) => dueQuery(query, ports.now()));
	await atEachLevel(ports, due, (nodes) =>
		writeAll(
			ports.store,
			nodes.map((node) => ({ verb: WRITE_VERB.merge, node })),
		),
	);
	return { completed: true };
}

/** Attempts `query`: evaluates its statement within the call in force and states the verdict and the keys its steps read. The queue
 *  states when the attempt ended, and writes a refusal the evaluation throws as the attempt's cause and remedy. */
export async function attemptStandingQuery(ports: TStalenessPorts, query: TStandingQuery): Promise<TAttemptOutcome> {
	const { verdict, readKeys } = await ports.evaluate(query);
	return { completed: true, fields: { verdict, readKeys: [...readKeys] } };
}

/** What one tick did at each level: its invalidations, then its standing queries. */
export type TStalenessTick = { readonly invalidations: TLevelTicks; readonly standingQueries: TLevelTicks };
/** What one tick's attempts of a queue did at each level. */
export type TLevelTicks = Readonly<Record<AccessLevel, TQueueTick>>;

/** Attempts the due records of `queue` one level at a time, the most restricted level first, each within a reader at that level, so the
 *  queue's own writes of a record, its hold and its outcome, and their announcements state the record's level. */
async function attemptAtEachLevel<T extends TQueued & { readonly accessLevel: AccessLevel }>(
	ports: TStalenessPorts,
	queue: TQueue<T>,
	attempt: (record: T) => Promise<TAttemptOutcome>,
	at: TQueueAt,
): Promise<TLevelTicks> {
	const ticks: [AccessLevel, TQueueTick][] = [];
	for (const level of ACCESS_BROADEST_FIRST) {
		const atLevel: TQueue<T> = { ...queue, filters: [{ predicate: "accessLevel", operator: "eq", value: level }] };
		ticks.push([level, await ports.atLevel(level, () => attemptDue(ports.store, atLevel, attempt, at))]);
	}
	return Object.fromEntries(ticks) as Record<AccessLevel, TQueueTick>;
}

/** Attempts the due invalidations, then the due standing queries, each level within a reader at that level. */
export async function stalenessTick(ports: TStalenessPorts, at: TQueueAt): Promise<TStalenessTick> {
	const invalidations = await attemptAtEachLevel(ports, INVALIDATION_QUEUE, (record) => attemptInvalidation(ports, record), at);
	const standingQueries = await attemptAtEachLevel(ports, STANDING_QUERY_QUEUE, (query) => attemptStandingQuery(ports, query), at);
	return { invalidations, standingQueries };
}

/** The type of the queue each record the engine writes is in, which a ticker declares as its collection. */
export const STALENESS_TYPES = [INVALIDATION_LABEL, STANDING_QUERY_LABEL] as const;
