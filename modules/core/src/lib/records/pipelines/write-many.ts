/**
 * Writes and removes a batch of units through a store's verbs. Each unit a store refuses is reported in its place while the others
 * are written or removed. A store without transactions writes and removes a batch one unit after another. A store with transactions
 * writes and removes up to `UNITS_PER_TRANSACTION` units in each, and pauses after it. A store that routes units to other stores
 * writes each consecutive run of units one store holds through that store's writeMany.
 */
import { errorDetail } from "../../domains/util.js";
import { RefusalError } from "../../domains/refusal-terms.js";
import { itemAt } from "../../domains/item-at.js";
import {
	isWritten,
	NODE_KEY,
	unitRefusal,
	WRITE_VERB,
	type TMergeNode,
	type TRemoval,
	type TUnitRefused,
	type TUnitRemoved,
	type TUnitWrite,
	type TUnitWritten,
	type TWritePort,
	type TWrittenRecord,
} from "../domains/unit.js";

/** The verbs that write a unit of a batch. */
type TUnitVerbs = Pick<TWritePort, "create" | "update" | "merge">;

/** A unit of a batch with what writes it: a store that writes it, or the caller's own write of it, which returns the record it wrote, or
 *  the store that writes it where its type was routed there since. A unit the caller refused before its write holds what the refusal threw. */
export type TRoutedUnit = TUnitThrough | TOwnRouted | { caught: unknown };
/** The caller's own write of a routed unit. */
type TOwnRouted = { own: () => Promise<TOwnWritten>; atOnce?: () => { done: TWrittenRecord } | undefined };
/** How a caller's own write of a unit ends. */
export type TOwnWritten = TWrittenRecord | TUnitThrough;

/** A unit the caller writes or removes itself. `atOnce` does so without an await, as a transaction of several units needs, and returns
 *  undefined where the unit has a check that awaits a read, which `own` then makes. */
export type TOwnUnit<T> = { own: () => Promise<T>; atOnce?: () => { done: T } | undefined };

/** How a caller's own store commits a batch: in transactions, each unit in a transaction inside one, with a pause after each. */
export type TBatchCommits = { transact: <T>(fn: () => T) => T; pause: () => Promise<void> };

/** How one of the caller's own units ended: with what it returned, or with what its refusal threw. */
type TEnded<T> = { done: T } | { caught: unknown };

/** The most units one transaction of a batch writes or removes. It keeps the time a transaction blocks its process short, and a batch
 *  commits far fewer times than it has units. */
export const UNITS_PER_TRANSACTION = 100;

/** Runs the units at the start of `units` that need no await in one transaction, and returns how each
 *  ended. A refused unit is undone alone. Where the transaction itself fails, each of its units ends with that failure. */
function endTogether<T>(units: readonly TOwnUnit<T>[], transact: TBatchCommits["transact"]): TEnded<T>[] {
	const ended: TEnded<T>[] = [];
	try {
		transact(() => {
			for (const { atOnce } of units) {
				try {
					const one = atOnce === undefined ? undefined : transact(atOnce);
					if (one === undefined) return;
					ended.push(one);
				} catch (caught) {
					ended.push({ caught });
				}
			}
		});
		return ended;
	} catch (caught) {
		return ended.length === 0 ? [{ caught }] : ended.map((one) => ("caught" in one ? one : { caught }));
	}
}

/** Runs the caller's own units in their order, and returns how each ended: in transactions of several units where `commits` is given, and
 *  one after another where it isn't. It pauses after each `UNITS_PER_TRANSACTION` units and after the last, so a caller's next batch or read
 *  doesn't extend the time the process is blocked. */
async function endEach<T>(units: readonly TOwnUnit<T>[], commits: TBatchCommits | undefined): Promise<TEnded<T>[]> {
	const ended: TEnded<T>[] = [];
	let paused = 0;
	// Planning a batch of several transactions holds the process too, so the first transaction starts after a pause.
	if (commits !== undefined && units.length > UNITS_PER_TRANSACTION) await commits.pause();
	while (ended.length < units.length) {
		const together = commits === undefined ? [] : endTogether(units.slice(ended.length, ended.length + UNITS_PER_TRANSACTION), commits.transact);
		if (together.length > 0) ended.push(...together);
		else
			ended.push(
				await itemAt(units, ended.length)
					.own()
					.then(
						(done) => ({ done }),
						(caught: unknown) => ({ caught }),
					),
			);
		if (commits !== undefined && (ended.length - paused >= UNITS_PER_TRANSACTION || ended.length === units.length)) {
			await commits.pause();
			paused = ended.length;
		}
	}
	return ended;
}

/** A unit of a batch that a store writes: through its writeMany in a batch, or through the unit's verb alone. */
type TUnitThrough = { write: TUnitWrite; through: TUnitVerbs & Pick<TWritePort, "writeMany"> };

/** Whether a store's writeMany writes a routed unit. */
const isThrough = (unit: TRoutedUnit | TOwnWritten): unit is TUnitThrough => "through" in unit;

/** Writes one unit of a batch through its verb, and returns the id of its record. */
function writeUnitOf(port: TUnitVerbs, unit: TUnitWrite): Promise<string> {
	if (unit.verb === WRITE_VERB.update) return port.update(unit.node, unit.version);
	return unit.verb === WRITE_VERB.create ? port.create(unit.node) : port.merge(unit.node);
}

/** Returns a store's outcomes of a batch's units. Throws where the store didn't return one outcome for each unit. */
function outcomeOfEach(units: readonly TUnitWrite[], outcomes: TUnitWritten[]): TUnitWritten[] {
	if (outcomes.length !== units.length) throw new Error(`the store returned ${outcomes.length} outcomes for ${units.length} units, and it must return one for each unit`);
	return outcomes;
}

/** The units of a run that start at `at` and that `through` writes, up to the first unit another store or the caller writes. */
function runThrough(routed: readonly TRoutedUnit[], at: number, through: Pick<TWritePort, "writeMany">): TUnitWrite[] {
	const run: TUnitWrite[] = [];
	for (let next = at; next < routed.length; next++) {
		const unit = itemAt(routed, next);
		if (!isThrough(unit) || unit.through !== through) break;
		run.push(unit.write);
	}
	return run;
}

/** Writes a unit as the caller does, or through the store its type was routed to since, and returns how it ended. */
async function endOwn({ own }: TOwnRouted): Promise<TUnitWritten> {
	const done = await own();
	return isThrough(done) ? itemAt(outcomeOfEach([done.write], await done.through.writeMany([done.write])), 0) : done;
}

/** The units of a run that start at `at` and that the caller writes itself, up to the first unit it doesn't. */
function runOwn(routed: readonly TRoutedUnit[], at: number): TOwnUnit<TUnitWritten>[] {
	const run: TOwnUnit<TUnitWritten>[] = [];
	for (let next = at; next < routed.length; next++) {
		const unit = itemAt(routed, next);
		if (!("own" in unit)) break;
		run.push({ ...unit, own: () => endOwn(unit) });
	}
	return run;
}

/** Writes routed units in their order, and returns how each ended: the record written with its level, or why it wasn't written. Each consecutive
 *  run of units one store writes is written through one call of that store's writeMany, in one transaction where the store offers
 *  one. Each run of units the caller writes itself is written after the units before it, as `commits` states (`endEach`). */
export async function writeRouted(routed: readonly TRoutedUnit[], commits?: TBatchCommits): Promise<TUnitWritten[]> {
	const written: TUnitWritten[] = [];
	while (written.length < routed.length) {
		const unit = itemAt(routed, written.length);
		if (isThrough(unit)) {
			const run = runThrough(routed, written.length, unit.through);
			written.push(...outcomeOfEach(run, await unit.through.writeMany(run)));
		} else if ("own" in unit)
			written.push(...(await endEach(runOwn(routed, written.length), commits)).map((one) => ("done" in one ? one.done : unitRefusal(one.caught, errorDetail(one.caught)))));
		else written.push(unitRefusal(unit.caught, errorDetail(unit.caught)));
	}
	return written;
}

/** Writes one routed unit, and returns the id of its record. Throws the unit's refusal as the store that refused it threw it, so a
 *  caller reads its cause, such as a record that changed since its read. */
export function writeRoutedOne(unit: TRoutedUnit): Promise<string> {
	if (isThrough(unit)) return writeUnitOf(unit.through, unit.write);
	if ("own" in unit) return unit.own().then((done) => (isThrough(done) ? writeUnitOf(done.through, done.write) : done.id));
	return Promise.reject(unit.caught instanceof Error ? unit.caught : new Error(errorDetail(unit.caught)));
}

/** Makes each removal in order, and returns the record each removed, or why the store didn't make it. */
export async function removeEach(
	port: Pick<TWritePort, "remove">,
	removals: readonly TRemoval[],
	batch?: { commits: TBatchCommits; atOnce: (removal: TRemoval) => { done: void } | undefined },
): Promise<TUnitRemoved[]> {
	const units = removals.map((removal) => ({ own: () => port.remove(removal), ...(batch === undefined ? {} : { atOnce: () => batch.atOnce(removal) }) }));
	const ended = await endEach(units, batch?.commits);
	return ended.map((one, at) => {
		const { label, id } = itemAt(removals, at);
		return "done" in one ? { removed: { label, id } } : unitRefusal(one.caught, errorDetail(one.caught));
	});
}

/** Writes `units` through `store.writeMany`, each merge that states the same node as an earlier one once, and returns the id of each
 *  unit's record, in their order. Throws where the store refuses a unit, with the refusal of each unit it refused, and with the cause
 *  and the remedy of the first refusal the store stated as data. */
export async function writeAll(store: Pick<TWritePort, "writeMany">, units: readonly TUnitWrite[]): Promise<string[]> {
	if (units.length === 0) return [];
	const { kept, positions } = distinctMerges(units);
	const outcomes = await store.writeMany(kept);
	const refusals = outcomes.filter((outcome): outcome is TUnitRefused => !isWritten(outcome));
	const refused = outcomes.flatMap((outcome, at) => (isWritten(outcome) ? [] : [`${unitRefusedAt(at + 1)}: ${outcome.refused}`]));
	const message = `${refusedUnitsStart(refused.length, kept.length)}: ${refused.join("; ")}`;
	const caused = refusals.find((refusal) => refusal.caused !== undefined)?.caused;
	if (caused !== undefined) throw new RefusalError(caused.refused, caused.remedy, message);
	if (refused.length > 0) throw new Error(message);
	const ids = outcomes.filter(isWritten).map(({ id }) => id);
	return positions.map((at) => itemAt(ids, at));
}

/** Merges `nodes` through `store.writeMany` as `writeAll` writes its units, and returns the id of each node's record, in their order. */
export const mergeAll = (store: Pick<TWritePort, "writeMany">, nodes: readonly TMergeNode[]): Promise<string[]> =>
	writeAll(
		store,
		nodes.map((node) => ({ verb: WRITE_VERB.merge, node })),
	);

/** The type and the id of the record `unit` writes, as a refusal names it. */
const unitName = (unit: TUnitWrite | undefined): string =>
	unit === undefined ? "a unit the batch doesn't hold" : `${String(unit.node[NODE_KEY.type])} ${String(unit.node.id ?? unit.node[NODE_KEY.id])}`;

/** The refusal of the write of `unit`, the record a write names, that a store refused for `refused`. */
export const unitWriteRefusal = (unit: string, refused: string): string => `the write of ${unit}: ${refused}`;

/** The start of the message for a batch whose units a store refused: how many of its units were refused. */
export const refusedUnitsStart = (refused: number, units: number): string => `the store refused ${refused} of ${units} units`;

/** The name of the unit at `unit`, its place in the batch from one, as a batch's refusal names it. */
export const unitRefusedAt = (unit: number): string => `unit ${unit}`;

/** The refusal of a batch whose writes a store refused, each one's refusal in `refused`. */
export const refusedWritesRefusal = (refused: readonly string[]): string => `the store refused ${refused.join("; ")}`;

/** Returns `units` without each merge that states the same node as an earlier merge of its record, where no unit between them writes
 *  the record, and the position among the units kept of each unit of `units`. A batch of writers that share a record, such as an
 *  assertor or a test case, then writes it once. */
function distinctMerges(units: readonly TUnitWrite[]): { kept: TUnitWrite[]; positions: number[] } {
	const kept: TUnitWrite[] = [];
	const mergesOf = new Map<string, Map<string, number>>();
	const positions = units.map((unit) => {
		const record = unitName(unit);
		if (unit.verb !== WRITE_VERB.merge) {
			mergesOf.delete(record);
			return kept.push(unit) - 1;
		}
		const node = JSON.stringify(unit.node);
		const merges = mergesOf.get(record) ?? new Map<string, number>();
		const earlier = merges.get(node);
		if (earlier !== undefined) return earlier;
		mergesOf.set(record, merges.set(node, kept.length));
		return kept.push(unit) - 1;
	});
	return { kept, positions };
}

/** Writes `units` through `store.writeMany` and returns, in their order, whether the store wrote each: false for a unit it refused because
 *  its record changed since its caller's read, or, for a create, because it holds the record, as a compare-and-swap another writer won.
 *  Throws where the store refuses a unit for another cause, with the refusal of each such unit. */
export async function writeUnlessChanged(store: Pick<TWritePort, "writeMany">, units: readonly TUnitWrite[]): Promise<boolean[]> {
	if (units.length === 0) return [];
	const outcomes = outcomeOfEach(units, await store.writeMany(units));
	const refused = outcomes.flatMap((outcome, at) => (isWritten(outcome) || outcome.changedSinceRead === true ? [] : [unitWriteRefusal(unitName(units[at]), outcome.refused)]));
	if (refused.length > 0) throw new Error(refusedWritesRefusal(refused));
	return outcomes.map(isWritten);
}
