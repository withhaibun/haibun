/**
 * Attempts the due records of a queue. A tick reads the records whose next attempt is due, the earliest first, and the active ones
 * whose hold ended, since the process that held them stopped. It holds each one before its attempt: it reads the record's version,
 * reads the record again, and updates it to active from that version, so a record another process holds is refused and left to it.
 * The update counts the attempt and states when the hold ends. The tick then runs the attempts within the queue's bound, and writes
 * each outcome on its record with the units its attempt writes, in one batch: completed, failed, or potential again after the
 * queue's wait. An attempt that throws fails its own record, so one record doesn't stop the others. The tick reads again while a
 * read returns as many records as the queue reads at once, or an attempt wrote units, which may be records due at once, until its
 * signal ends it.
 */
import { errorDetail } from "../../domains/util.js";
import { backoffMs } from "../../domains/pacing.js";
import { eachTogether } from "../../pipelines/together.js";
import type { IQuadStore } from "../../steps/ports.js";
import { SortOrderSchema } from "../../steps/domains/quad-types.js";
import { QUEUE_ORDER, QUEUE_STATUS_FIELD, QUEUED_STATUS, type TAttemptOutcome, type TQueue, type TQueued, type TQueueTick } from "../domains/queue.js";
import { NODE_KEY, WRITE_VERB, type TNode, type TReadVersion, type TUnitWrite } from "../domains/unit.js";

/** The reads and writes of a queue's store. */
export type TQueueStore = Pick<IQuadStore, "readRecords" | "versionOf" | "writeMany">;

/** The time a tick reads, and the signal that ends it. */
export type TQueueAt = { readonly now: () => Date; readonly signal: AbortSignal };

/** The statuses of a record a tick reads: potential, and active, whose hold may have ended. */
const READ_STATUSES = [QUEUED_STATUS.potential, QUEUED_STATUS.active];

/** Whether `record` is due at `now`: potential or held by an attempt whose hold ended, at or past its scheduled time. */
const isDue = (record: TQueued, now: Date): boolean =>
	READ_STATUSES.includes(record.actionStatus as (typeof READ_STATUSES)[number]) && Date.parse(record[QUEUE_ORDER]) <= now.getTime();

/** Attempts each due record of `queue` through `attempt`, and returns what the tick did. */
export async function attemptDue<T extends TQueued>(
	store: TQueueStore,
	queue: TQueue<T>,
	attempt: (record: T, signal: AbortSignal) => Promise<TAttemptOutcome>,
	at: TQueueAt,
): Promise<TQueueTick> {
	const tick: TQueueTick = { attempted: 0, completed: 0, failed: 0, again: 0 };
	for (;;) {
		if (at.signal.aborted) return tick;
		const due = await dueRecords(store, queue, at.now());
		const held = await holdEach(store, queue, due, at.now());
		const [ended, attempting] = partition(held, ({ attempts }) => attempts > queue.attempts);
		const outcomes: TAttemptOutcome[] = [
			...ended.map(() => ({ completed: false, error: `its ${queue.attempts} attempts ended while an attempt held it`, again: false }) as const),
			...(await eachTogether(
				attempting,
				(record) => attempt(record, at.signal).catch((err: unknown): TAttemptOutcome => ({ completed: false, error: errorDetail(err), again: false })),
				queue.together,
			)),
		];
		await writeOutcomes(store, queue, [...ended, ...attempting], outcomes, at.now(), tick);
		if (due.length < queue.batch && !outcomes.some(({ with: units }) => units !== undefined && units.length > 0)) return tick;
	}
}

/** The records of `queue` due at `now`, the earliest first, at most the queue's batch. */
async function dueRecords<T extends TQueued>(store: TQueueStore, queue: TQueue<T>, now: Date): Promise<T[]> {
	const { vertices } = await store.readRecords({
		label: queue.label,
		filters: [
			{ predicate: QUEUE_STATUS_FIELD, operator: "in", value: QUEUED_STATUS.potential, values: [...READ_STATUSES] },
			{ predicate: QUEUE_ORDER, operator: "lte", value: now.toISOString() },
		],
		sortBy: QUEUE_ORDER,
		sortOrder: SortOrderSchema.enum.asc,
		limit: queue.batch,
		skipCount: true,
	});
	return vertices.map((vertex) => queue.parse(vertex));
}

/** Holds each of `due` for one attempt, and returns each record a hold took, with the attempt counted. A record whose version changed
 *  since its read, or that isn't due as it is read again, another process holds or ended. */
async function holdEach<T extends TQueued>(store: TQueueStore, queue: TQueue<T>, due: readonly T[], now: Date): Promise<T[]> {
	if (due.length === 0) return [];
	const versions = await Promise.all(due.map(({ id }) => store.versionOf({ label: queue.label, id })));
	const { vertices } = await store.readRecords({ label: queue.label, named: due.map(({ id }) => id), limit: due.length, skipCount: true });
	const reread = new Map(vertices.map((vertex) => queue.parse(vertex)).map((record) => [record.id, record]));
	const holdEnds = new Date(now.getTime() + queue.holdMs).toISOString();
	const candidates = due.flatMap((record, at): { record: T; version: TReadVersion }[] => {
		const current = reread.get(record.id);
		const version = versions[at];
		return current === undefined || version === undefined || !isDue(current, now) ? [] : [{ record: current, version }];
	});
	const units = candidates.map(
		({ record, version }): TUnitWrite => ({ verb: WRITE_VERB.update, node: { [NODE_KEY.type]: queue.label, id: record.id, ...heldAs(record, holdEnds) }, version }),
	);
	const written = await store.writeMany(units);
	return candidates.flatMap(({ record }, at) => {
		const unit = written[at];
		return unit !== undefined && "id" in unit ? [{ ...record, ...heldAs(record, holdEnds) }] : [];
	});
}

/** The fields of `record` once an attempt holds it until `holdEnds`: active, with the attempt counted. */
const heldAs = (record: TQueued, holdEnds: string) => ({ actionStatus: QUEUED_STATUS.active, attempts: record.attempts + 1, [QUEUE_ORDER]: holdEnds });

/** Writes each record's outcome with the units its attempt writes, in one batch, and counts each in `tick`. Throws where the store
 *  refuses a unit, once the others are written. */
async function writeOutcomes<T extends TQueued>(
	store: TQueueStore,
	queue: TQueue<T>,
	records: readonly T[],
	outcomes: readonly TAttemptOutcome[],
	now: Date,
	tick: TQueueTick,
): Promise<void> {
	const units = records.flatMap((record, at): TUnitWrite[] => {
		const outcome = outcomes[at];
		if (outcome === undefined) throw new Error(`the attempt of ${record.id} didn't return its outcome`);
		const node: TUnitWrite = { verb: WRITE_VERB.merge, node: outcomeNode(queue, record, outcome, now, tick) };
		return outcome.with === undefined ? [node] : [...outcome.with, node];
	});
	tick.attempted += records.length;
	const refused = (await store.writeMany(units)).flatMap((written) => ("refused" in written ? [written.refused] : []));
	if (refused.length > 0) throw new Error(`the store refused ${refused.length} of the ${units.length} units a tick of ${queue.label} wrote: ${refused.join("; ")}`);
}

/** The node that states how `record` stands after `outcome`, counted in `tick`. */
function outcomeNode<T extends TQueued>(queue: TQueue<T>, record: T, outcome: TAttemptOutcome, now: Date, tick: TQueueTick): TNode {
	const node = { [NODE_KEY.type]: queue.label, id: record.id };
	const ended = now.toISOString();
	if (outcome.completed) {
		tick.completed++;
		return { ...node, actionStatus: QUEUED_STATUS.completed, endedAtTime: ended };
	}
	if (!outcome.again || record.attempts >= queue.attempts) {
		tick.failed++;
		return { ...node, actionStatus: QUEUED_STATUS.failed, error: outcome.error, endedAtTime: ended };
	}
	tick.again++;
	const waited = now.getTime() + backoffMs(queue.retry, record.attempts);
	const due = Math.max(waited, outcome.notBefore?.getTime() ?? waited);
	return { ...node, actionStatus: QUEUED_STATUS.potential, error: outcome.error, [QUEUE_ORDER]: new Date(due).toISOString() };
}

/** The items of `items` that `holds` holds, and the others. */
function partition<T>(items: readonly T[], holds: (item: T) => boolean): [T[], T[]] {
	return [items.filter(holds), items.filter((item) => !holds(item))];
}
