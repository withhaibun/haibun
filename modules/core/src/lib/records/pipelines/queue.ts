/**
 * Attempts the due records of a queue. A round reads the records whose next attempt is due, the earliest first, and the active ones
 * whose hold ended, since the process that held them stopped. It holds each one before its attempt: it reads the record's version,
 * reads the record again, and updates it to active from that version. A record another process holds is refused and left to it. The
 * update counts the attempt and states when the hold ends. The round then runs the attempts within the queue's bound, and writes each
 * outcome as its attempt ends, as an update from the version its hold wrote. An outcome whose hold another process took over is
 * refused, and the other process's state stands. An attempt that throws fails its own record, and the others are attempted. An
 * attempt the tick's signal ended, with a result a later attempt may complete, is due again without counting as an attempt.
 *
 * An attempt that didn't complete states a refusal or a failure. A refusal is written as its cause and its remedy, with their text as
 * the record's error. A failure is written as its message, and the cause and the remedy of an earlier refusal are removed.
 *
 * A queue of wholes and parts completes a whole once each of its parts has ended. A whole whose attempt writes its parts waits as
 * potential. After each round, a waiting whole whose last part ended in that round is made due, and its next attempt completes it.
 *
 * The queue writes the records of its type on the path of that type alone, so a type whose declaration states that its writers alone write it can be queued. An attempt runs off that
 * path, as the steps it runs do.
 *
 * A tick runs rounds until a round holds zero records, its signal ends it, or its time to start a round has passed.
 */
import { writeUnlessChanged } from "./write-many.js";
import { errorDetail } from "../../domains/util.js";
import { carriedRefusal, refusalSaid } from "../../transport/domains/rpc-wire.js";
import { backoffMs, type TTogether } from "../../domains/pacing.js";
import { eachTogether } from "../../pipelines/together.js";
import type { IQuadStore } from "../../steps/ports.js";
import type { TSearchCondition } from "../../steps/domains/quad-types.js";
import { pageBound, SortOrderSchema } from "../../steps/domains/quad-types.js";
import { dueAgainAt, dueAt, QUEUE_ORDER, QUEUE_STATUS_FIELD, type TAttemptOutcome, type TAttemptResult, type TQueue, type TQueued, type TQueueTick } from "../domains/queue.js";
import type { TCausedRefusal } from "../../domains/refusal-terms.js";
import { runOutsideEngineWrite, runWritingOf } from "../domains/engine-writes.js";
import { NODE_KEY, WRITE_VERB, type TNode, type TReadVersion, type TUnitWrite } from "../domains/unit.js";
import { AccessQuery } from "../../domains/resources.js";
import { ACTION_STATUS, type TActionStatus, isUnfinished, UNFINISHED_STATUSES } from "../../domains/action-status.js";

/** The reads and writes of a queue's store. */
export type TQueueStore = Pick<IQuadStore, "readRecords" | "versionOf" | "writeMany">;

/** The time a tick reads, the signal that ends it, and the time after which it doesn't start another round. */
export type TQueueAt = { readonly now: () => Date; readonly signal: AbortSignal; readonly startsRoundsUntil: Date };

/** The condition of an unended record. */
const UNFINISHED_FILTER: TSearchCondition = { predicate: QUEUE_STATUS_FIELD, operator: "in", value: ACTION_STATUS.potential, values: [...UNFINISHED_STATUSES] };

/** Whether `record` is due at `now`: potential or held by an attempt whose hold ended, at or past its scheduled time. */
const isDue = (record: TQueued, now: Date): boolean => isUnfinished(record.actionStatus) && Date.parse(record[QUEUE_ORDER]) <= now.getTime();

/** A record an attempt holds, with the version its hold wrote. The attempt's outcome is written from that version. */
type THeld<T> = { record: T; version: TReadVersion };

/** How a written outcome counts in a tick. */
type TCount = (tick: TQueueTick) => void;
/** The count of each outcome in a tick. */
const COUNT = {
	ended: (tick: TQueueTick) => void tick.completed++,
	refused: (tick: TQueueTick) => void tick.failed++,
	again: (tick: TQueueTick) => void tick.again++,
	continued: (tick: TQueueTick) => void tick.continued++,
	awaiting: (tick: TQueueTick) => void tick.awaiting++,
} satisfies Record<string, TCount>;
/** The counts of the outcomes that end a record. */
const ENDING: readonly TCount[] = [COUNT.ended, COUNT.refused];

/** Attempts each due record of `queue` through `attempt`, and returns what the tick did. */
export async function attemptDue<T extends TQueued>(
	store: TQueueStore,
	queue: TQueue<T>,
	attempt: (record: T, signal: AbortSignal) => Promise<TAttemptOutcome>,
	at: TQueueAt,
): Promise<TQueueTick> {
	const tick: TQueueTick = { attempted: 0, completed: 0, failed: 0, again: 0, continued: 0, awaiting: 0, superseded: 0 };
	while (!at.signal.aborted && at.now().getTime() < at.startsRoundsUntil.getTime()) {
		const held = await holdEach(store, queue, await dueRecords(store, queue, at.now()), at.now());
		if (held.length === 0) return tick;
		const ended = await eachTogether(held, (one) => attemptAndWrite(store, queue, one, attempt, at, tick), heldTogether(queue.together));
		await wakeWholes(store, queue, ended.flat(), at.now());
	}
	return tick;
}

/** Writes `writes`, each of a record of `queue`, and returns which of them were written: the others name a record another process wrote since its read. */
const writeQueued = <T extends TQueued>(store: TQueueStore, { label }: TQueue<T>, writes: readonly TUnitWrite[]) => runWritingOf(label, () => writeUnlessChanged(store, writes));

/** The bound of a queue's attempts, over the records its holds took. */
function heldTogether<T>({ most, perKey }: TTogether<T>): TTogether<THeld<T>> {
	return perKey === undefined ? { most } : { most, perKey: { of: ({ record }) => perKey.of(record), most: perKey.most } };
}

/** Attempts the record `held` holds, writes its outcome from the version its hold wrote, and counts it in `tick`. Returns the record
 *  where its outcome ended it, and its whole is then checked. Throws where the store refuses the outcome for another cause than a hold
 *  another process took over. */
async function attemptAndWrite<T extends TQueued>(
	store: TQueueStore,
	queue: TQueue<T>,
	{ record, version }: THeld<T>,
	attempt: (record: T, signal: AbortSignal) => Promise<TAttemptOutcome>,
	at: TQueueAt,
	tick: TQueueTick,
): Promise<T[]> {
	const outcome = await attemptHeld(queue, record, attempt, at.signal);
	const { node, count } = await outcomeNode(store, queue, record, outcome, at.now());
	const [written] = await writeQueued(store, queue, [{ verb: WRITE_VERB.update, node, version }]);
	tick.attempted++;
	if (written !== true) {
		tick.superseded++;
		return [];
	}
	count(tick);
	return ENDING.includes(count) ? [record] : [];
}

/** An attempt that didn't complete. */
export type TNotCompleted = Exclude<TAttemptResult, { completed: true }>;

/** The result of an attempt that `err` ended, which a later attempt may complete where `again` holds: the cause and the remedy of a
 *  refusal `err` carries, or else its message, after `context` where the caller states what failed. */
export function failedAttempt(err: unknown, again: boolean, context?: string): TNotCompleted {
	const { refused, remedy } = carriedRefusal(err);
	if (refused !== undefined && remedy !== undefined) return { completed: false, refused, remedy, again };
	return { completed: false, error: context === undefined ? errorDetail(err) : `${context}: ${errorDetail(err)}`, again };
}

/** What an attempt that didn't complete states as text: its refusal's cause and remedy, or its failure's message. */
export const attemptSaid = (result: TNotCompleted): string => ("refused" in result ? refusalSaid(result.refused, result.remedy) : result.error);

/** The fields that state what an attempt that didn't complete returned: a refusal's cause and remedy with their text as the error, or
 *  a failure's message, with the cause and the remedy an earlier refusal stated removed. */
const notCompletedFields = (result: TNotCompleted) => ({
	error: attemptSaid(result),
	refused: "refused" in result ? result.refused : null,
	remedy: "refused" in result ? result.remedy : null,
});

/** The fields of a record that joins its queue as failed at `now`, since what it would have done is refused before an attempt. */
export const refusedAtOnce = ({ refused, remedy }: TCausedRefusal, now: Date) => ({
	...dueAt(now),
	actionStatus: ACTION_STATUS.failed,
	endedAtTime: now.toISOString(),
	...notCompletedFields({ completed: false, refused, remedy, again: false }),
});

/** Attempts `record`: an attempt that throws fails it, with the refusal it threw where it threw one, and one whose record's attempts
 *  ended while a hold held it fails it. Where the tick's signal ended the attempt with a result a later attempt may complete, without a
 *  time its party states, it continues. */
async function attemptHeld<T extends TQueued>(
	queue: TQueue<T>,
	record: T,
	attempt: (record: T, signal: AbortSignal) => Promise<TAttemptOutcome>,
	signal: AbortSignal,
): Promise<TAttemptOutcome> {
	if (record.attempts > queue.attempts) return { completed: false, error: `its ${queue.attempts} attempts ended while an attempt held it`, again: false };
	const outcome = await runOutsideEngineWrite(() => attempt(record, signal)).catch((err: unknown): TAttemptOutcome => failedAttempt(err, false));
	const cutOff = signal.aborted && "again" in outcome && outcome.again && outcome.notBefore === undefined;
	return cutOff ? { completed: false, continues: true } : outcome;
}

/** The records of `queue` due at `now` that satisfy its filters, the earliest first, at most the queue's batch. */
async function dueRecords<T extends TQueued>(store: TQueueStore, queue: TQueue<T>, now: Date): Promise<T[]> {
	const { vertices } = await store.readRecords({
		accessLevel: AccessQuery.all,
		label: queue.label,
		filters: [UNFINISHED_FILTER, { predicate: QUEUE_ORDER, operator: "lte", value: now.toISOString() }, ...(queue.filters === undefined ? [] : queue.filters)],
		sortBy: QUEUE_ORDER,
		sortOrder: SortOrderSchema.enum.asc,
		bound: pageBound(queue.batch),
		skipCount: true,
	});
	return vertices.map((vertex) => queue.parse(vertex));
}

/** Holds each of `due` for one attempt, and returns each record a hold took, with the attempt counted, and the version the hold wrote.
 *  A record whose version changed since its read, or that isn't due as it is read again, another process holds or ended. */
async function holdEach<T extends TQueued>(store: TQueueStore, queue: TQueue<T>, due: readonly T[], now: Date): Promise<THeld<T>[]> {
	if (due.length === 0) return [];
	const versioned = await withVersions(store, queue, due);
	const reread = await recordsNamed(
		store,
		queue,
		due.map(({ id }) => id),
	);
	const holdEnds = new Date(now.getTime() + queue.holdMs).toISOString();
	const candidates = versioned.flatMap(({ record, version }): THeld<T>[] => {
		const current = reread.get(record.id);
		return current === undefined || !isDue(current, now) ? [] : [{ record: current, version }];
	});
	const written = await writeQueued(
		store,
		queue,
		candidates.map(({ record, version }) => versionedUpdate(queue.label, record, heldAs(record, holdEnds), version)),
	);
	const taken = candidates.flatMap(({ record }, at) => (written[at] === true ? [{ ...record, ...heldAs(record, holdEnds) }] : []));
	return await withVersions(store, queue, taken);
}

/** Each of `records` with its version, as the store holds it. */
const withVersions = <T extends TQueued>(store: TQueueStore, queue: TQueue<T>, records: readonly T[]): Promise<THeld<T>[]> =>
	Promise.all(records.map(async (record) => ({ record, version: await store.versionOf({ label: queue.label, id: record.id }) })));

/** The records of `queue` that `ids` name, by id. */
async function recordsNamed<T extends TQueued>(store: TQueueStore, queue: TQueue<T>, ids: readonly string[]): Promise<Map<string, T>> {
	if (ids.length === 0) return new Map();
	const { vertices } = await store.readRecords({ accessLevel: AccessQuery.all, label: queue.label, named: [...ids], bound: pageBound(ids.length), skipCount: true });
	return new Map(vertices.map((vertex) => queue.parse(vertex)).map((record) => [record.id, record]));
}

/** The fields of `record` once an attempt holds it until `holdEnds`: active, with the attempt counted. */
const heldAs = (record: TQueued, holdEnds: string) => ({ actionStatus: ACTION_STATUS.active, attempts: record.attempts + 1, [QUEUE_ORDER]: holdEnds });

/** The fields of `record` once its attempt ends it with `status` at `ended`. Its scheduled time states when that attempt began, the end
 *  of the hold less the hold's length, so a record that ends before its hold does is never scheduled after it ended. */
const endedAs = <T extends TQueued>(queue: TQueue<T>, record: T, status: TActionStatus, ended: string) => ({
	actionStatus: status,
	[QUEUE_ORDER]: new Date(Date.parse(record[QUEUE_ORDER]) - queue.holdMs).toISOString(),
	endedAtTime: ended,
});

/** The update of `fields` of the `label` record `record` read at `version`, at the level it is held at. */
const versionedUpdate = (label: string, { id, accessLevel }: TQueued, fields: Record<string, unknown>, version: TReadVersion): TUnitWrite => ({
	verb: WRITE_VERB.update,
	node: { [NODE_KEY.type]: label, id, accessLevel, ...fields },
	version,
});

/** The longest wait an attempt's `notBefore` sets, one day: another party states that time, and a later one would leave the record, and the
 *  whole it is a part of, waiting without an end. */
export const LONGEST_STATED_WAIT_MS = 86_400_000;

/** The node that states how `record` stands after `outcome`, and its count. A whole that awaits its parts completes where each of
 *  them has ended, and else waits one hold. The part that ends last makes it due sooner, and a whole whose last part's end another
 *  process wrote is due again once the hold passes. */
async function outcomeNode<T extends TQueued>(store: TQueueStore, queue: TQueue<T>, record: T, outcome: TAttemptOutcome, now: Date): Promise<{ node: TNode; count: TCount }> {
	const node = { [NODE_KEY.type]: queue.label, id: record.id, accessLevel: record.accessLevel };
	const ended = now.toISOString();
	const completed = endedAs(queue, record, ACTION_STATUS.completed, ended);
	if (outcome.completed) return { node: { ...node, ...outcome.fields, ...(outcome.dueAgain === undefined ? completed : dueAgainAt(outcome.dueAgain)) }, count: COUNT.ended };
	if ("continues" in outcome)
		return { node: { ...node, ...outcome.fields, actionStatus: ACTION_STATUS.potential, attempts: record.attempts - 1, [QUEUE_ORDER]: ended }, count: COUNT.continued };
	if ("awaitsParts" in outcome) {
		if ((await anUnendedPart(store, queue, record.id)) === undefined) return { node: { ...node, ...outcome.fields, ...completed }, count: COUNT.ended };
		const recovers = new Date(now.getTime() + queue.holdMs).toISOString();
		return { node: { ...node, ...outcome.fields, actionStatus: ACTION_STATUS.potential, attempts: record.attempts - 1, [QUEUE_ORDER]: recovers }, count: COUNT.awaiting };
	}
	const stated = notCompletedFields(outcome);
	if (!outcome.again || record.attempts >= queue.attempts) return { node: { ...node, ...stated, ...endedAs(queue, record, ACTION_STATUS.failed, ended) }, count: COUNT.refused };
	const waited = now.getTime() + backoffMs(queue.retry, record.attempts);
	const due = outcome.notBefore === undefined ? waited : Math.max(waited, Math.min(outcome.notBefore.getTime(), now.getTime() + LONGEST_STATED_WAIT_MS));
	return { node: { ...node, ...stated, actionStatus: ACTION_STATUS.potential, [QUEUE_ORDER]: new Date(due).toISOString() }, count: COUNT.again };
}

/** The field of a part of `queue` that holds the id of its whole. Throws for a queue that doesn't state its parts. */
function partOfField<T extends TQueued>(queue: TQueue<T>): string {
	if (queue.parts === undefined)
		throw new Error(`an attempt of ${queue.label} waits for its parts to end, but the queue declares no parts, so there is no field that links a part to its whole`);
	return queue.parts.partOf;
}

/** An unended part of the whole `whole` of `queue`, or undefined where each of its parts has ended. */
async function anUnendedPart<T extends TQueued>(store: TQueueStore, queue: TQueue<T>, whole: string): Promise<T | undefined> {
	const { vertices } = await store.readRecords({
		accessLevel: AccessQuery.all,
		label: queue.label,
		filters: [{ predicate: partOfField(queue), operator: "eq", value: whole }, UNFINISHED_FILTER],
		bound: pageBound(1),
		skipCount: true,
	});
	return vertices.map((vertex) => queue.parse(vertex))[0];
}

/** The id of the whole a part of `queue` names, or undefined for a record that isn't a part. */
function wholeOf<T extends TQueued>(queue: TQueue<T>, record: T): string | undefined {
	if (queue.parts === undefined) return undefined;
	const whole = (record as Record<string, unknown>)[queue.parts.partOf];
	return typeof whole === "string" ? whole : undefined;
}

/** Makes due each waiting whole of the records whose outcomes ended them in a round, where each of its parts has ended: a whole that
 *  is potential and not due, whose next attempt then completes it. The update is from the version read, and a whole another process
 *  wrote since stands. */
async function wakeWholes<T extends TQueued>(store: TQueueStore, queue: TQueue<T>, ended: readonly T[], now: Date): Promise<void> {
	const wholes = [...new Set(ended.flatMap((record) => [wholeOf(queue, record)].filter((whole): whole is string => whole !== undefined)))];
	if (wholes.length === 0) return;
	const read = await recordsNamed(store, queue, wholes);
	const waiting = [...read.values()].filter((whole) => whole.actionStatus === ACTION_STATUS.potential && !isDue(whole, now));
	const settled = await Promise.all(waiting.map(async (whole) => ((await anUnendedPart(store, queue, whole.id)) === undefined ? [whole] : [])));
	const waking = await withVersions(store, queue, settled.flat());
	await writeQueued(
		store,
		queue,
		waking.map(({ record, version }) => versionedUpdate(queue.label, record, { [QUEUE_ORDER]: now.toISOString() }, version)),
	);
}
