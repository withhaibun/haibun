/**
 * Writes and removes a batch of units through a store's verbs. A store without transactions writes and removes a batch one unit
 * after another, and each unit it refuses is reported in its place while the others are written or removed. A store that routes
 * units to other stores writes each consecutive run of units one store holds through that store's writeMany.
 */
import { errorDetail } from "../../domains/util.js";
import { RefusalError } from "../../domains/refusal-terms.js";
import { itemAt } from "../../domains/item-at.js";
import {
	isWritten,
	NODE_KEY,
	unitRefusal,
	WRITE_VERB,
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

/** A unit of a batch with what writes it: a store that writes it, or the caller's own write of it, which returns the record it wrote.
 *  A unit the caller refused before its write holds what the refusal threw. */
export type TRoutedUnit = TUnitThrough | { own: () => Promise<TWrittenRecord> } | { caught: unknown };

/** A unit of a batch that a store writes: through its writeMany in a batch, or through the unit's verb alone. */
type TUnitThrough = { write: TUnitWrite; through: TUnitVerbs & Pick<TWritePort, "writeMany"> };

/** Whether a store's writeMany writes a routed unit. */
const isThrough = (unit: TRoutedUnit): unit is TUnitThrough => "through" in unit;

/** Writes one unit of a batch through its verb, and returns the id of its record. */
const writeUnitOf = (port: TUnitVerbs, unit: TUnitWrite): Promise<string> => (unit.verb === WRITE_VERB.update ? port.update(unit.node, unit.version) : port[unit.verb](unit.node));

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

/** Writes routed units in their order, and returns how each ended: the record written with its level, or why it wasn't written. Each consecutive
 *  run of units one store writes is written through one call of that store's writeMany, in one transaction where the store offers
 *  one. Each unit the caller writes itself is written after the units before it. */
export async function writeRouted(routed: readonly TRoutedUnit[]): Promise<TUnitWritten[]> {
	const written: TUnitWritten[] = [];
	while (written.length < routed.length) {
		const unit = itemAt(routed, written.length);
		if (isThrough(unit)) {
			const run = runThrough(routed, written.length, unit.through);
			written.push(...outcomeOfEach(run, await unit.through.writeMany(run)));
		} else if ("own" in unit)
			written.push(
				await unit.own().then(
					(written): TUnitWritten => written,
					(caught: unknown) => unitRefusal(caught, errorDetail(caught)),
				),
			);
		else written.push(unitRefusal(unit.caught, errorDetail(unit.caught)));
	}
	return written;
}

/** Writes one routed unit, and returns the id of its record. Throws the unit's refusal as the store that refused it threw it, so a
 *  caller reads its cause, such as a record that changed since its read. */
export function writeRoutedOne(unit: TRoutedUnit): Promise<string> {
	if (isThrough(unit)) return writeUnitOf(unit.through, unit.write);
	if ("own" in unit) return unit.own().then(({ id }) => id);
	return Promise.reject(unit.caught instanceof Error ? unit.caught : new Error(errorDetail(unit.caught)));
}

/** Makes each removal in order, and returns the record each removed, or why the store didn't make it. */
export async function removeEach(port: Pick<TWritePort, "remove">, removals: readonly TRemoval[]): Promise<TUnitRemoved[]> {
	const removed: TUnitRemoved[] = [];
	for (const removal of removals)
		removed.push(
			await port.remove(removal).then(
				() => ({ removed: { label: removal.label, id: removal.id } }),
				(caught: unknown) => ({ refused: errorDetail(caught) }),
			),
		);
	return removed;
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
