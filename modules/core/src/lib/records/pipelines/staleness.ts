/**
 * The staleness engine over a store (reactive-proof-graph.md, "Design note: the staleness engine"). A written record whose dependents
 * or standing queries read it joins the queue as an invalidation within the write's transaction. A tick attempts each due invalidation:
 * it reads the records that depend on the invalidated one and writes an invalidation of each, which flags it stale, and at depth 0 it
 * makes due each standing query that read the written record at a level that reads it. The tick then evaluates each due standing query.
 * A tick attempts each queue one level at a time, within a reader at that level, so what a standing query's evaluation reads, the
 * queue's writes of each record and their announcements state that level. A flagged step cell, a Note that holds a statement, is
 * dispatched again within a reader at the cell's level where its statement is a read, and written again, so it reads current, and a write
 * of it flags the later cells of its branch, which are dispatched again in turn. A tick dispatches at most `REDISPATCH_BOUND` cells.
 */
import * as z from "zod";
import { Access, ACCESS_BROADEST_FIRST, AccessQuery, statedLevel, type AccessLevel, moreRestricted, AccessLevelSchema, readMoreWidely } from "../../domains/access-levels.js";
import { VERDICT, type TVerdict } from "../../domains/protocol.js";
import { canonicalJson } from "../../domains/content-address.js";
import { runEngineWrite, runOutsideEngineWrite } from "../domains/engine-writes.js";
import type { TWaypointVerdict } from "../../actuality/pipelines/prove-waypoint.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, verdictAssertions } from "../../domains/earl.js";
import { LinkRelations, NOTE_LABEL, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { SEQ_PATH_FIELD } from "../../actuality/domains/seq-path.js";
import { NoteSchema } from "../../domains/note-domain.js";
import { sharedTestCaseLevel, writeEarlAssertions } from "./earl-assertions.js";
import { assertionsOfTests } from "./corrections.js";
import { callLevelOf, readCeiling, readingAsStated, returnedLevel, runAsInstance, writeBound } from "../../domains/capability-context.js";
import { recordReadAction } from "../../domains/actions.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { refusalError, requestRemedy } from "../../transport/domains/rpc-wire.js";
import type { TStatedStatement } from "../../steps/domains/statement-value.js";
import type { TRegisteredDomain } from "../../domains/domain-definition.js";
import { writeKeysOf } from "../../actuality/derivations/store-keys.js";
import type { TAttemptOutcome, TQueue, TQueued, TQueueTick } from "../domains/queue.js";
import { curieOf, NODE_KEY, recordOfCurie, referencedNames, referenceTo, WRITE_VERB, type TNode, type TRecordName, type TRemoval } from "../domains/unit.js";
import type { TStatedUnit, TUnitEdge } from "../derivations/unit-parts.js";
import {
	INVALIDATION_FANOUT,
	INVALIDATION_LABEL,
	INVALIDATION_QUEUE,
	InvalidationSchema,
	REDISPATCH_BOUND,
	STANDING_QUERY_ASSERTOR,
	STANDING_QUERY_BOUND,
	STANDING_QUERY_EDGE,
	STANDING_QUERY_LABEL,
	STANDING_QUERY_QUEUE,
	StandingQuerySchema,
	type TInvalidation,
	type TStandingQuery,
} from "../domains/invalidation.js";
import {
	childInvalidations,
	declaredWaypointStatement,
	dueQuery,
	endOfVerdict,
	isWaypointQuery,
	standingQueryTest,
	redispatchesRefused,
	registeredQuery,
	rootInvalidation,
	standingQueriesRefused,
	subscriptionsMatching,
	stalenessDeclarations,
	undeclaredWaypointRefused,
	STANDING_QUERY_LEVELS,
	writeOf,
	type TDependent,
	type TStalenessDeclarations,
} from "../derivations/dependencies.js";
import { attemptDue, refusedAtOnce, type TQueueAt, type TQueueStore } from "./queue.js";
import { mergeAll, writeUnlessChanged } from "./write-many.js";
import { recordOf, unreadRecords, type TRecordReader } from "./record-reads.js";
import type { TReadAsInstance } from "../../steps/ports.js";
import { holdsOneOf, pageBound, SortOrderSchema, type TSearchCondition } from "../../steps/domains/quad-types.js";
import type { TRefusalCause } from "../../domains/refusal.js";
import type { TRemedy } from "../../transport/domains/rpc-wire.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { itemAt } from "../../domains/item-at.js";

/** A standing query's evaluation: the verdict of the statement it holds with its cause where it isn't proved, the store keys the
 *  statement's steps read, the record of the step that evaluated it. */
export type TEvaluation = TWaypointVerdict & { readonly readKeys: readonly string[]; readonly step: string };

/** A step cell of a thread: a Note that holds the statement it dispatches, at the Note's level. */
export type TStepCell = { readonly id: string; readonly accessLevel: AccessLevel; readonly statement: TStatedStatement };

/** What a dispatch of a step cell again did: the record of the step it ran, which the cell states as its `seqPath`,
 *  or the refusal of a statement the engine doesn't dispatch again, with its cause and its remedy. */
export type TRedispatch = { readonly step: string } | { readonly refused: TRefusalCause; readonly remedy: TRemedy };

/**
 * What the engine runs with: the store, the registered domains it reads dependencies from, the time, and three boundaries its caller holds.
 * - `atLevel` runs work as a reader at a level alone, so its reads are bounded at the level, and its writes and their announcements state it.
 * - `asInstance` runs a read without the ceiling of the call that writes, so a write's dependents are read whatever its writer reads.
 * - `evaluate` evaluates the statement a standing query holds within the call in force and returns its verdict and the keys it read.
 *   It throws the refusal of a statement that isn't a read, which the queue writes as the attempt's refusal.
 * - `declaredStatements` returns the statement of each rule of the waypoint `outcome` whose proof reads, in every scope the world
 *   declares: each feature's, each library background's and each saved declaration's, whichever feature is in scope.
 * - `redispatch` dispatches the statement a step cell holds again within the call in force, as a step whose record replies to the cell,
 *   where the statement is a read, and returns the refusal of one that isn't.
 */
export type TStalenessPorts = {
	readonly store: TQueueStore;
	readonly domains: Readonly<Record<string, TRegisteredDomain>>;
	readonly now: () => Date;
	readonly atLevel: <T>(level: AccessLevel, work: () => Promise<T>) => Promise<T>;
	readonly asInstance: TReadAsInstance;
	readonly evaluate: (query: TStandingQuery) => Promise<TEvaluation>;
	readonly declaredStatements: (outcome: string) => readonly TStatedStatement[];
	readonly redispatch: (cell: TStepCell) => Promise<TRedispatch>;
};

/** The dependents one read returned, and how many records it returned, plumbing and instrumentation among them. */
type TDependents = { readonly reached: number; readonly dependents: readonly TDependent[] };
const NO_DEPENDENTS: TDependents = { reached: 0, dependents: [] };

/** The step cells one tick dispatched again, which `REDISPATCH_BOUND` bounds. */
type TRedispatches = { made: number };

/** Reads at most `limit` records that reach `record` through one of `relations`, each with the relations that reach it. */
async function reachingRecords(ports: TStalenessPorts, relations: readonly string[], record: TRecordName, limit: number): Promise<readonly Record<string, unknown>[]> {
	if (relations.length === 0) return [];
	return (
		await ports.store.readRecords({
			references: { label: record.label, id: record.id, via: [...relations] },
			bound: pageBound(limit),
			skipCount: true,
			accessLevel: AccessQuery.all,
		})
	).vertices;
}

/** The records that depend on `record` through one of `relations`, and how many records the read returned, at most one past `INVALIDATION_FANOUT`. */
async function dependentsOf(ports: TStalenessPorts, declarations: TStalenessDeclarations, record: TRecordName, relations: readonly string[]): Promise<TDependents> {
	const reaching = await reachingRecords(ports, relations, record, INVALIDATION_FANOUT + 1);
	return { reached: reaching.length, dependents: reaching.flatMap((vertex) => declarations.dependentOf(vertex) ?? []) };
}

/** What was derived from each record that a change of `record` adds to or takes from: the targets of the `addsTo` edges that the store holds of it as `held`, and those of the edges `stated`, which the change states. */
async function derivedFromWhatHolds(
	ports: TStalenessPorts,
	declarations: TStalenessDeclarations,
	record: TRecordName,
	held: Readonly<Record<string, unknown>> | undefined,
	stated: readonly TUnitEdge[],
): Promise<TDependents> {
	const adds = declarations.addsTo(record.label);
	const targets = [...adds.flatMap((rel) => referencedNames(held?.[rel])), ...stated.filter(({ rel }) => adds.includes(rel)).map(({ label, id }) => ({ label, id }))];
	const unique = new Map(targets.map((target) => [curieOf(target), target]));
	return allDependents(await Promise.all([...unique.values()].map((target) => dependentsOf(ports, declarations, target, declarations.derivations))));
}

/** The dependents of several reads, each once. */
const allDependents = (read: readonly TDependents[]): TDependents => ({
	reached: read.reduce((sum, { reached }) => sum + reached, 0),
	dependents: [...new Map(read.flatMap(({ dependents }) => dependents).map((dependent) => [curieOf(dependent), dependent])).values()],
});

/** Reads the standing queries, at most one past `STANDING_QUERY_BOUND`, so a caller reads whether there are more than the bound. */
async function standingQueries(ports: TStalenessPorts): Promise<TStandingQuery[]> {
	const { vertices } = await ports.store.readRecords({ label: STANDING_QUERY_LABEL, bound: pageBound(STANDING_QUERY_BOUND + 1), skipCount: true, accessLevel: AccessQuery.all });
	return vertices.map((vertex) => StandingQuerySchema.parse(vertex));
}

/** The read of an invalidation's staleness: the store's read function, and a read as the instance. */
export type TStaleReadPorts = Pick<TStalenessPorts, "asInstance"> & { readonly store: TRecordReader };

/** The condition that a field holds one of `values`. */
const oneOf = (predicate: string, values: readonly string[]): TSearchCondition => ({ predicate, operator: "in", value: itemAt(values, 0), values: [...new Set(values)] });

/** The latest invalidation that names each record of `records`, by the time of the write that started it, among those the call in force
 *  reads, by `curieOf` of the record. One read of each type, latest first, so each record's first is its latest. Where the records have
 *  more invalidations than one read returns, the read is made again for the records it found none of, so each read finds a further one. */
async function latestInvalidations(store: TRecordReader, records: readonly TRecordName[]): Promise<Map<string, TInvalidation>> {
	const latest = new Map<string, TInvalidation>();
	const readType = async ([label, named]: [string, TRecordName[]]): Promise<void> => {
		const left = new Set(named.map(({ id }) => id));
		while (left.size > 0) {
			const limit = left.size === 1 ? 1 : MAX_PAGE_ROWS;
			const filters = [oneOf("invalidatedType", [label]), oneOf("invalidatedId", [...left])];
			const { vertices } = await store.readRecords({
				label: INVALIDATION_LABEL,
				filters,
				sortBy: "atTime",
				sortOrder: "desc",
				accessLevel: AccessQuery.all,
				bound: pageBound(limit),
				skipCount: true,
			});
			for (const vertex of vertices) {
				const invalidation = InvalidationSchema.parse(vertex);
				if (left.delete(invalidation.invalidatedId)) latest.set(curieOf({ label, id: invalidation.invalidatedId }), invalidation);
			}
			if (vertices.length < limit) return;
		}
	};
	await Promise.all([...Map.groupBy(records, ({ label }) => label)].map(readType));
	return latest;
}

/** The latest invalidation that names `record`, by the time of the write that started it, among those the call in force reads. */
async function latestInvalidation(store: TRecordReader, record: TRecordName): Promise<TInvalidation | undefined> {
	return (await latestInvalidations(store, [record])).get(curieOf(record));
}

/** The record of the standing query `subscriber` registers as `name` for `statement`, at the level the call in force writes at, due at `now`, with the path `sourcePath` of the file whose line
 *  watches it where the line states one. */
// C-DECISION: an evaluation reads as a reader at its query's level, so a query is registered at a level its line's author reads at, and a call that writes above what it reads is refused. An evaluation reads
// each record at its level, so a call that names the confidential records it reads registers an unrestricted query alone.
export async function watchedQuery(name: string, statement: TStatedStatement, subscriber: string, now: Date, sourcePath?: string): Promise<TNode> {
	const level = callLevelOf(STANDING_QUERY_LEVELS);
	const readsAt = await readingAsStated(async () => returnedLevel(readCeiling()));
	const action = recordReadAction({ accessLevel: level });
	if (readMoreWidely(readsAt, level)) throw refusalError({ refused: { cause: REFUSAL_CAUSE.lacksAction, action }, remedy: requestRemedy(action) });
	return registeredQuery(name, statement, level, subscriber, now, sourcePath);
}

/** Whether `latest`, the latest invalidation of a record, states the record stale: a write of a record it depends on started it, and
 *  the record's own write didn't. */
const flagsStale = (latest: TInvalidation | undefined): latest is TInvalidation => latest !== undefined && latest.depth > 0;

// X-DECISION: a write's own invalidation is confidential, so a reader below that level doesn't read it. Whether a record the reader reads as
// flagged was written again is read as the instance, which states to the reader only that a record it reads was written.
/** The invalidation that states each record of `records` stale to the call in force, by `curieOf` of the record: the latest that names
 *  it among those the call reads, where a write of a record it depends on started that invalidation and the record wasn't written again
 *  since. A record that is current, or of which the call doesn't read an invalidation, isn't among them. Two reads of each type: the
 *  invalidations the call reads, and those of the flagged records read as the instance. */
export async function staleInvalidations(ports: TStaleReadPorts, records: readonly TRecordName[]): Promise<Map<string, TInvalidation>> {
	const flagged = [...(await latestInvalidations(ports.store, records))].filter(([, latest]) => flagsStale(latest));
	if (flagged.length === 0) return new Map();
	const named = flagged.map(([, { invalidatedType, invalidatedId }]) => ({ label: invalidatedType, id: invalidatedId }));
	const current = await ports.asInstance(() => latestInvalidations(ports.store, named));
	return new Map(flagged.filter(([key]) => flagsStale(current.get(key))));
}

/** The invalidation that states `record` stale to the call in force, as `staleInvalidations` reads it. Undefined where the record is
 *  current, or the call doesn't read an invalidation of it. */
export async function staleInvalidation(ports: TStaleReadPorts, record: TRecordName): Promise<TInvalidation | undefined> {
	return (await staleInvalidations(ports, [record])).get(curieOf(record));
}

// X-DECISION: a write makes due each standing query that read the whole store (`STORE_WIDE`), whoever wrote it, an observation Note
// the instance writes on its own included: a store-wide read can return any record a reader reads, and the engine doesn't sort writes
// by their author. An evaluation that ends as the last one did writes nothing (`evaluatedAlike`), and the invalidations take a bounded
// share of each tick (`INVALIDATIONS_SHARE`), so frequent writes add evaluations alone and don't leave a standing query unevaluated.
// X-DECISION: a write of a record an invalidation flags stale joins the queue, so its own invalidation at depth 0 states that it was
// written again, which reads it current, whether or not a record depends on it.
/** What a written unit joins the queue with, read before the unit's transaction opens, its dependents as the instance: its root invalidation, where the
 *  unit's record takes part and a record reaches it through a dependency relation, an invalidation flags it stale, or a standing query
 *  read a key the write generates. A created record has no dependents yet and isn't flagged, so a create is matched against the standing
 *  queries alone. */
export async function invalidationOfWrite(ports: TStalenessPorts, unit: TStatedUnit): Promise<readonly TNode[]> {
	const { record, verb, parts } = unit;
	const declarations = stalenessDeclarations(ports.domains);
	if (!declarations.starts(record.label)) return [];
	const ending = await endOfStepShown(ports, unit);
	return await ports.asInstance(async () => {
		const rewritten = verb !== WRITE_VERB.create;
		const depended = rewritten && (await reachingRecords(ports, declarations.relations, record, 1)).length > 0;
		const adds = declarations.addsTo(record.label).length > 0;
		const held = rewritten && adds ? await recordOf(ports.store, record.label, record.id, AccessQuery.all) : undefined;
		const own = parts.find(({ label, id }) => label === record.label && id === record.id);
		const derived = adds ? await derivedFromWhatHolds(ports, declarations, record, held, own === undefined ? [] : own.edges) : NO_DEPENDENTS;
		const flagged = rewritten && !depended && flagsStale(await latestInvalidation(ports.store, record));
		const keys = new Set(writeKeysOf(record.label, record.id));
		if (derived.dependents.length > 0) return [...changeInvalidations(ports, record, levelOfChange(held, own?.fields.accessLevel), derived), ...ending];
		const starts = depended || flagged || (await standingQueries(ports)).some(({ readKeys }) => readKeys !== undefined && readKeys.some((key) => keys.has(key)));
		// U-DECISION: the root is confidential, since it states which record was written; each invalidation of a dependent states the level
		// of what its reader reads changed.
		return [...(starts ? [rootInvalidation(record, ports.now(), Access.confidential)] : []), ...ending];
	});
}

// C-DECISION: the dependents that a change takes with it are read before it and written with its root: once the change is made, a removed record has no dependents that a read returns, and an edge that
// placed the record in a collection can be gone. The other dependents are read at the attempt of the root, as they are for any write.
/** The invalidations that a change of `record` at `level` joins the queue with: its own, and one of each of `derived`. Where they pass the bound of one invalidation, its own alone, which states the refusal. */
function changeInvalidations(ports: TStalenessPorts, record: TRecordName, level: AccessLevel, { reached, dependents }: TDependents): readonly TNode[] {
	const root = rootInvalidation(record, ports.now(), Access.confidential);
	const children = childInvalidations(root, level, reached, dependents, ports.now());
	return "refused" in children ? [{ ...root, ...refusedAtOnce(children, ports.now()) }] : [root, ...children.nodes];
}

/** The level at which a reader reads that a record changed: the more restricted of the level it is held at and the level a write states. */
function levelOfChange(held: Readonly<Record<string, unknown>> | undefined, stated: unknown): AccessLevel {
	const levels = [held?.accessLevel, stated].flatMap((level) => AccessLevelSchema.safeParse(level).data ?? []);
	return levels.length === 0 ? Access.confidential : levels.reduce(moreRestricted);
}

/** What a removal joins the queue with, read before its transaction opens: its root invalidation with one of each record that depends on what it removes, where there is one. The removal of an edge is a write of its
 *  record, and the removal of a reference removes no record. */
export async function invalidationOfRemoval(ports: TStalenessPorts, { label, id, edge, reference }: TRemoval): Promise<readonly TNode[]> {
	const record = { label, id };
	if (reference === true) return [];
	if (edge !== undefined) return await invalidationOfWrite(ports, { verb: WRITE_VERB.update, version: undefined, record, parts: [] });
	const declarations = stalenessDeclarations(ports.domains);
	if (!declarations.starts(label)) return [];
	return await ports.asInstance(async () => {
		const held = await recordOf(ports.store, label, id, AccessQuery.all);
		if (held === undefined) return [];
		const read = allDependents([await dependentsOf(ports, declarations, record, declarations.relations), await derivedFromWhatHolds(ports, declarations, record, held, [])]);
		return read.dependents.length === 0 ? [] : changeInvalidations(ports, record, levelOfChange(held, undefined), read);
	});
}

// X-DECISION: one rule states until when a verdict holds: the `validUntil` of the record of the step that read it, which dispatch writes from the periods the step compared with
// the time of verification. What shows that verdict reads it from there: a standing query's next evaluation is due at that time, and a step cell's write joins the queue with
// the invalidation of its step at that time, which flags the cell as a write of a record it depends on does. A cell that ran again since names another step, so it isn't flagged.
// C-DECISION: a record states no `validUntil` where a more confidential step beneath it read the time, so where it states none and isn't at the most confidential level, the earliest end that a
// step beneath it states is read, in one read of one record however many steps the proof has. These are the steps whose ends dispatch reads for the record itself, so an end can be of
// a part the verdict isn't judged by, and the statement is then proved again earlier than it must be, and never later.
// C-DECISION: the end is read as the call in force reads it, a cell's writer's or a standing query's level, since what is flagged at that time shows it: a step the call doesn't read
// states no end, as a step that doesn't exist.
/** The first time at which the verdict of the step `step`, as the call in force reads it, may no longer hold: a millisecond after the `validUntil` of its record, or, where the record leaves that out, after the
 *  earliest one a step beneath it states. Undefined where no period ends it. */
async function verdictEnd(ports: TStalenessPorts, step: string): Promise<Date | undefined> {
	if (!writeBound().readsRecords) return undefined;
	const held = await recordOf(ports.store, SEQ_PATH_LABEL, step, AccessQuery.all);
	if (held === undefined) return undefined;
	const leavesOut = held[SEQ_PATH_FIELD.validUntil] === undefined && statedLevel(held.accessLevel) !== Access.confidential;
	const until = (leavesOut ? await firstEndBeneath(ports.store, step, String(held[SEQ_PATH_FIELD.generatedAtTime])) : held)?.[SEQ_PATH_FIELD.validUntil];
	return until === undefined ? undefined : new Date(Date.parse(z.iso.datetime().parse(until)) + 1);
}

/** The record of a step beneath the step `step`, which started at `start`, that states the earliest end of a period, or undefined where none states one. */
async function firstEndBeneath(store: TRecordReader, step: string, start: string): Promise<Record<string, unknown> | undefined> {
	const filters: TSearchCondition[] = [
		{ predicate: SEQ_PATH_FIELD.id, operator: "startsWith", value: `${step}.` },
		// A period's end is stated where it hadn't passed as the statement was proved, so it isn't before the start of the step.
		{ predicate: SEQ_PATH_FIELD.validUntil, operator: "gte", value: start },
	];
	const { vertices } = await store.readRecords({
		label: SEQ_PATH_LABEL,
		accessLevel: AccessQuery.all,
		filters,
		sortBy: SEQ_PATH_FIELD.validUntil,
		sortOrder: SortOrderSchema.enum.asc,
		bound: pageBound(1),
		skipCount: true,
	});
	return vertices[0];
}

/** The invalidation, due once its verdict no longer holds, of each step whose record `unit` names as the one its record last ran. */
async function endOfStepShown(ports: TStalenessPorts, { record, parts }: TStatedUnit): Promise<readonly TNode[]> {
	const steps = parts.filter(({ label, id }) => label === NOTE_LABEL && id === record.id).flatMap(({ edges }) => edges.filter(({ rel }) => rel === LinkRelations.SEQ_PATH.rel));
	const ends = await Promise.all(steps.map(async ({ id }) => ({ step: { label: SEQ_PATH_LABEL, id }, end: await verdictEnd(ports, id) })));
	return ends.flatMap(({ step, end }) => (end === undefined ? [] : [endOfVerdict(step, end, ports.now())]));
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
 *  write reaches, and for a dependent's, dispatches it again where it is a step cell. A record the store no longer holds has nothing to
 *  flag. Refuses a set of dependents or of standing queries past its bound, as a refusal whose cause states the bound and whose remedy
 *  opens the upstream record. */
async function attemptInvalidation(ports: TStalenessPorts, invalidation: TInvalidation, redispatches: TRedispatches): Promise<TAttemptOutcome> {
	const record = { label: invalidation.invalidatedType, id: invalidation.invalidatedId };
	const held = await ports.asInstance(() => recordOf(ports.store, record.label, record.id, AccessQuery.all));
	if (held === undefined) return { completed: true };
	const level = statedLevel(held.accessLevel);
	const declarations = stalenessDeclarations(ports.domains);
	const { reached, dependents } = await ports.asInstance(() => dependentsOf(ports, declarations, record, declarations.relations));
	const children = childInvalidations(invalidation, invalidation.depth === 0 ? level : invalidation.accessLevel, reached, dependents, ports.now());
	if ("refused" in children) return { completed: false, ...children, again: false };
	await atEachLevel(ports, children.nodes, (nodes) =>
		runEngineWrite(() =>
			writeUnlessChanged(
				ports.store,
				nodes.map((node) => ({ verb: WRITE_VERB.create, node })),
			),
		),
	);
	if (invalidation.depth > 0) return await attemptStepCell(ports, record, held, redispatches);
	const queries = await ports.asInstance(() => standingQueries(ports));
	if (queries.length > STANDING_QUERY_BOUND) return { completed: false, ...standingQueriesRefused(record, queries.length), again: false };
	const own = record.label === EARL_LABEL.assertion ? assertedSubject(held) : undefined;
	const others = queries.filter(({ id }) => curieOf({ label: STANDING_QUERY_LABEL, id }) !== own);
	const due = subscriptionsMatching(writeOf(record, level), others).map((query) => dueQuery(query, ports.now()));
	await atEachLevel(ports, due, (nodes) => runEngineWrite(() => mergeAll(ports.store, nodes)));
	return { completed: true };
}

/** The subject an EARL assertion states, which is the CURIE of the standing query whose evaluation wrote it where the engine wrote it. */
const assertedSubject = (assertion: Readonly<Record<string, unknown>>): string | undefined => referencedNames(assertion[EARL_ASSERTION_EDGE.subject])[0]?.id;

// X-DECISION: a flagged Note that holds a statement is a step cell. A Note that doesn't, as a prose cell and a turn's question or response
// Note, isn't dispatched again: it stays flagged, and the cell's control sends the turn to its model again. A cell's dispatch runs as a
// reader at the cell's level, without the principal of its author, whose proof the engine doesn't hold. A cell refused past the bound, or whose
// statement the engine doesn't dispatch again, fails its invalidation with the refusal and isn't attempted again; it stays flagged.
/** Dispatches the step cell `record` again, held as `held`, where it is a Note that holds a statement and a write of it since doesn't read it
 *  current, within `REDISPATCH_BOUND` dispatches in the tick, and writes it again with the record of the step that ran, so its own write's
 *  invalidation states it current and flags the later cells of its branch. A cell written while its statement ran isn't written again,
 *  since that write starts an invalidation of its own. Each other record has nothing to dispatch. */
async function attemptStepCell(ports: TStalenessPorts, record: TRecordName, held: Record<string, unknown>, redispatches: TRedispatches): Promise<TAttemptOutcome> {
	if (record.label !== NOTE_LABEL) return { completed: true };
	const { statement, accessLevel } = NoteSchema.parse(held);
	if (statement === undefined) return { completed: true };
	if (!flagsStale(await ports.asInstance(() => latestInvalidation(ports.store, record)))) return { completed: true };
	redispatches.made += 1;
	if (redispatches.made > REDISPATCH_BOUND) return { completed: false, ...redispatchesRefused(record, redispatches.made), again: false };
	const level = statedLevel(accessLevel);
	const version = await ports.asInstance(() => ports.store.versionOf(record));
	const dispatched = await ports.atLevel(level, () => ports.redispatch({ id: record.id, accessLevel: level, statement }));
	if ("refused" in dispatched) return { completed: false, ...dispatched, again: false };
	const cell = { [NODE_KEY.type]: NOTE_LABEL, id: record.id, accessLevel: level, seqPath: dispatched.step };
	await ports.atLevel(level, () => writeUnlessChanged(ports.store, [{ verb: WRITE_VERB.update, node: cell, version }]));
	return { completed: true };
}

/** The records `readKeys` name by their typed CURIEs: the records a statement read one at a time. A key of a type or of the whole store doesn't name a record. */
const recordsNamedBy = (readKeys: readonly string[]): TRecordName[] => readKeys.flatMap((key) => [recordOfCurie(key)].flatMap((name) => (name === undefined ? [] : [name])));

/** The references of the records `readKeys` name, which `prov:used` states. */
const usedRecords = (readKeys: readonly string[]) => recordsNamedBy(readKeys).map(({ label, id }) => referenceTo(label, id));

// X-DECISION: each standing query asserts an EARL test case on each evaluation that changes what it states: a waypoint's query the
// waypoint's test case, and a query `watch` names a test case of its own, which its id names (`standingQueryTest`), so any watched
// statement has a verdict a record can conform to and no watched statement states a waypoint's. A record is a waypoint's where its id is the one the waypoint's outcome
// derives (`isWaypointQuery`), and its statement is evaluated only where a rule of that outcome declares it, in any scope, so a record
// written around the registration doesn't assert a test case its statement doesn't prove. The assertion is written at the standing
// query's level and holds what its evaluation read (`prov:used`); the test case is written at the level `sharedTestCaseLevel` states.
// The engine writes it as the instance acting as itself, since its declared assertor states it, within the reader's call at the
// query's level that bounds the evaluation's reads.
/** Attempts `query`: evaluates its statement within the call in force, writes the evaluation's EARL assertion of the verdict against
 *  the query's test case (`standingQueryTest`), with the records the statement read as the assertion's `prov:used`,
 *  and states the verdict, the keys its steps read and the record of the step that evaluated it. Refuses a waypoint's standing query
 *  whose statement no declared rule of the waypoint states, before it evaluates it. The queue states when the attempt ended, and writes a
 *  refusal the evaluation throws as the attempt's cause and remedy. */
export async function attemptStandingQuery(ports: TStalenessPorts, query: TStandingQuery): Promise<TAttemptOutcome> {
	if (isWaypointQuery(query)) {
		const declared = ports.declaredStatements(query.name);
		if (declaredWaypointStatement(declared, query) === undefined) return { completed: false, ...undeclaredWaypointRefused(query, declared), again: false };
	}
	const evaluation = await ports.evaluate(query);
	const { verdict, step } = evaluation;
	const test = standingQueryTest(query);
	const readKeys = await keysRead(ports, await withoutOwnAssertions(ports, query, test.id, evaluation.readKeys));
	const cause = evaluation.verdict === VERDICT.proved ? undefined : evaluation.cause;
	const dueAgain = await verdictEnd(ports, step);
	// The evaluation reached its fixpoint: its record and its assertion already state it, so it writes neither again.
	if (evaluatedAlike(query, { verdict, cause, readKeys })) return { completed: true, dueAgain };
	const info = evaluation.verdict === VERDICT.proved ? query.statement.line : evaluation.cause;
	const subject = { id: curieOf({ label: STANDING_QUERY_LABEL, id: query.id }) };
	const testCaseLevel = await sharedTestCaseLevel(ports.store, { label: EARL_LABEL.testCase, id: test.id }, query.accessLevel);
	// The engine's assertion is the instance's own, made by its declared assertor, written at the query's level.
	const asserted = verdictAssertions(STANDING_QUERY_ASSERTOR, subject, test, { step, verdict, info, used: usedRecords(readKeys), accessLevel: query.accessLevel, testCaseLevel });
	await runAsInstance(() => writeEarlAssertions(ports.store, asserted, ports.now().toISOString()));
	return {
		completed: true,
		dueAgain,
		fields: { verdict, cause: cause === undefined ? null : cause, readKeys: [...readKeys], [STANDING_QUERY_EDGE.evaluatedBy]: referenceTo(SEQ_PATH_LABEL, step) },
	};
}

// X-DECISION: a subscriber that registers a standing query and reads its verdict next is served by its own call, not by the engine's
// schedule: a tick shares its rounds with the invalidation queue (`INVALIDATIONS_SHARE`), attempts each queue one level at a time, and one
// evaluation runs about as long as a tick, so a query registered partway through a long tick waits for the round its turn comes in. The
// record stays due either way, so the tick evaluates it again on the next write it read, as it does for every later evaluation.
/** Evaluates the standing query the store holds at `id` where it states no verdict yet, and writes what its attempt states onto its record:
 *  its first verdict lands with its registration. A query the store doesn't hold, one that already states a verdict, and an attempt that
 *  didn't complete leave the record as it is: the queue holds an unevaluated query due, so its next tick states what the attempt refused or
 *  threw on the record, which is where a failed evaluation of a standing query is read. */
export async function evaluateAtRegistration(ports: TStalenessPorts, id: string): Promise<void> {
	const held = await ports.asInstance(() => recordOf(ports.store, STANDING_QUERY_LABEL, id, AccessQuery.all));
	if (held === undefined) return;
	const query = StandingQuerySchema.parse(held);
	if (query.verdict !== undefined) return;
	const attempted = await ports.atLevel(query.accessLevel, () => runOutsideEngineWrite(() => attemptStandingQuery(ports, query))).catch(() => ({ completed: false }) as const);
	if (!attempted.completed || attempted.fields === undefined) return;
	await ports.atLevel(query.accessLevel, () =>
		runEngineWrite(() => mergeAll(ports.store, [{ [NODE_KEY.type]: STANDING_QUERY_LABEL, id, accessLevel: query.accessLevel, ...attempted.fields }])),
	);
}

// X-DECISION: the keys an evaluation states leave out the assertions the engine wrote of the query itself. An evaluation that reads
// the records which reference a passage, as the annotations of a record do, reads the assertions whose `prov:used` names that passage, so
// each evaluation would read one assertion more than the last, state other keys, and write another assertion, without a fixpoint.
/** The keys `readKeys` holds, less the keys of the assertions the engine wrote of `query` against its test case `test`, which its own
 *  evaluations wrote and which state nothing its next evaluation reads of others. */
async function withoutOwnAssertions(ports: TStalenessPorts, query: TStandingQuery, test: string, readKeys: readonly string[]): Promise<readonly string[]> {
	const subject = curieOf({ label: STANDING_QUERY_LABEL, id: query.id });
	const own = await ports.asInstance(() => assertionsOfTests(ports.store, [test], [holdsOneOf(EARL_ASSERTION_EDGE.subject, [subject])]));
	const keys = new Set((own.get(test) ?? []).map(({ assertion }) => curieOf({ label: EARL_LABEL.assertion, id: assertion })));
	return readKeys.filter((key) => !keys.has(key));
}

// C-DECISION: a store that leaves out a link to a record its caller doesn't read finds that record by its id, so the keys of an evaluation's reads can name a record its
// reader doesn't read. The query states its keys at its own level, so it leaves that key out. A read by an id has the key of the record's type too, so a write of the record still makes the query due.
/** The keys `readKeys` holds, less the key of each record that a store holds and the reader in force, at the query's level, doesn't read. */
async function keysRead(ports: TStalenessPorts, readKeys: readonly string[]): Promise<readonly string[]> {
	const unread = await unreadRecords(ports.store, recordsNamedBy(readKeys), ports.asInstance);
	return readKeys.filter((key) => !unread.has(key));
}

/** Whether `query`'s last evaluation stated the verdict, the cause and the set of read keys `evaluation` states. */
const evaluatedAlike = (query: TStandingQuery, evaluation: { verdict: TVerdict; cause: string | undefined; readKeys: readonly string[] }): boolean =>
	query.verdict === evaluation.verdict &&
	query.cause === evaluation.cause &&
	query.readKeys !== undefined &&
	canonicalJson([...new Set(query.readKeys)].sort()) === canonicalJson([...new Set(evaluation.readKeys)].sort());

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

/** The share of a tick's rounds that its invalidations start within. The standing queries start rounds in the rest, and in any share the
 *  invalidations leave, so writes that keep the invalidation queue due don't leave a standing query unevaluated. */
export const INVALIDATIONS_SHARE = 0.5;

/** Returns `at` with its rounds starting until `share` of the time left before its own end. */
const sharedRounds = (at: TQueueAt, share: number): TQueueAt => {
	const now = at.now().getTime();
	return { ...at, startsRoundsUntil: new Date(now + (at.startsRoundsUntil.getTime() - now) * share) };
};

/** Attempts the due invalidations within `INVALIDATIONS_SHARE` of the tick's rounds, then the due standing queries within the rest, each
 *  level within a reader at that level, dispatching at most `REDISPATCH_BOUND` step cells again. */
export async function stalenessTick(ports: TStalenessPorts, at: TQueueAt): Promise<TStalenessTick> {
	const redispatches: TRedispatches = { made: 0 };
	const invalidations = await attemptAtEachLevel(ports, INVALIDATION_QUEUE, (record) => attemptInvalidation(ports, record, redispatches), sharedRounds(at, INVALIDATIONS_SHARE));
	const standingQueries = await attemptAtEachLevel(ports, STANDING_QUERY_QUEUE, (query) => attemptStandingQuery(ports, query), at);
	return { invalidations, standingQueries };
}

/** The type of the queue each record the engine writes is in, which a ticker declares as its collection. */
export const STALENESS_TYPES = [INVALIDATION_LABEL, STANDING_QUERY_LABEL] as const;
